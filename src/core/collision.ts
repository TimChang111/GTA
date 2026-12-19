import type { ParsedBuilding, Point2D } from './types';

export interface BuildingCollider {
  id: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  footprint: readonly Point2D[];
}

export interface CollisionResult {
  x: number;
  z: number;
  vx: number;
  vz: number;
  collided: boolean;
  impactStrength: number; // [0, 1] scaled by normal impact speed
}

export const CAR_COLLISION_RADIUS = 1.65;

export function buildCollidersFromBuildings(
  buildings: readonly ParsedBuilding[],
): BuildingCollider[] {
  const out: BuildingCollider[] = [];
  for (const b of buildings) {
    const fp = b.footprint;
    if (fp.length < 3) continue;
    let minX = fp[0].x;
    let maxX = fp[0].x;
    let minZ = fp[0].z;
    let maxZ = fp[0].z;
    for (let i = 1; i < fp.length; i++) {
      const p = fp[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    out.push({
      id: b.id,
      minX,
      maxX,
      minZ,
      maxZ,
      footprint: fp,
    });
  }
  return out;
}

function pointInPolygonXZ(px: number, pz: number, poly: readonly Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const zi = poly[i].z;
    const xj = poly[j].x;
    const zj = poly[j].z;
    const intersect =
      zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { cx: number; cz: number; distSq: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-8) {
    const ex = px - ax;
    const ez = pz - az;
    return { cx: ax, cz: az, distSq: ex * ex + ez * ez };
  }
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + dx * t;
  const cz = az + dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return { cx, cz, distSq: ex * ex + ez * ez };
}

/**
 * Lightweight circle-vs-building-polygon collision resolver.
 * Strictly operates on pre-filtered nearby colliders (within ~30m).
 * Pushes the vehicle out along the wall normal and slides smoothly along the wall
 * while removing only normal kinetic energy proportional to impact speed.
 */
export function resolveBuildingCollisions(
  x: number,
  z: number,
  vx: number,
  vz: number,
  colliders: readonly BuildingCollider[],
  radius = CAR_COLLISION_RADIUS,
): CollisionResult {
  let outX = x;
  let outZ = z;
  let outVx = vx;
  let outVz = vz;
  let collided = false;
  let maxImpact = 0;

  if (colliders.length === 0) {
    return { x: outX, z: outZ, vx: outVx, vz: outVz, collided: false, impactStrength: 0 };
  }

  const radiusSq = radius * radius;

  // Two short solver passes eliminate corner jitter when wedged between adjacent walls
  for (let pass = 0; pass < 2; pass++) {
    let hitThisPass = false;

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (
        outX + radius < c.minX ||
        outX - radius > c.maxX ||
        outZ + radius < c.minZ ||
        outZ - radius > c.maxZ
      ) {
        continue;
      }

      const fp = c.footprint;
      const inside = pointInPolygonXZ(outX, outZ, fp);

      // Find nearest edge segment on the footprint polygon
      let bestDistSq = Infinity;
      let bestCx = 0;
      let bestCz = 0;
      for (let e = 0; e < fp.length; e++) {
        const a = fp[e];
        const b = fp[(e + 1) % fp.length];
        const hit = closestPointOnSegment2D(outX, outZ, a.x, a.z, b.x, b.z);
        if (hit.distSq < bestDistSq) {
          bestDistSq = hit.distSq;
          bestCx = hit.cx;
          bestCz = hit.cz;
        }
      }

      if (!inside && bestDistSq >= radiusSq) {
        continue;
      }

      const dist = Math.sqrt(bestDistSq);
      let nx = 0;
      let nz = 1;
      let pushDist = 0;

      if (inside) {
        // Vehicle center is inside building: push out across nearest edge back to radius clearance
        if (dist > 1e-5) {
          nx = (bestCx - outX) / dist;
          nz = (bestCz - outZ) / dist;
        }
        pushDist = dist + radius + 0.04;
      } else {
        if (dist > 1e-5) {
          nx = (outX - bestCx) / dist;
          nz = (outZ - bestCz) / dist;
        }
        pushDist = radius - dist + 0.01;
      }

      outX += nx * pushDist;
      outZ += nz * pushDist;

      // Remove inward normal velocity component and add light wall friction for clean sliding
      const vn = outVx * nx + outVz * nz;
      if (vn < 0) {
        const normalSpeed = -vn;
        // Slight bounce (0.14) prevents dead stops while clearly conveying solid wall impact
        const restitution = normalSpeed > 4 ? 0.14 : 0.0;
        outVx -= (1 + restitution) * vn * nx;
        outVz -= (1 + restitution) * vn * nz;

        // Tangential scrape friction proportional to impact
        const tx = -nz;
        const tz = nx;
        const vt = outVx * tx + outVz * tz;
        const scrapeRetention = Math.max(0.55, 1 - Math.min(0.35, normalSpeed * 0.015));
        const newVt = vt * scrapeRetention;
        outVx += (newVt - vt) * tx;
        outVz += (newVt - vt) * tz;

        const impact = Math.min(1, normalSpeed / 22);
        if (impact > maxImpact) maxImpact = impact;
      }

      collided = true;
      hitThisPass = true;
    }

    if (!hitThisPass) break;
  }

  return {
    x: outX,
    z: outZ,
    vx: outVx,
    vz: outVz,
    collided,
    impactStrength: maxImpact,
  };
}
