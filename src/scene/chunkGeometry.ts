import * as THREE from 'three';
import { CHUNK_SIZE, type ChunkData } from '../core/chunkTypes';
import { ROAD_TIER_STYLES } from '../core/cities';
import type { ParsedBuilding, ParsedRoad, ParsedWater, Point2D } from '../core/types';

export interface SharedChunkMaterials {
  road: THREE.MeshStandardMaterial;
  dash: THREE.MeshBasicMaterial;
  building: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function createSharedChunkMaterials(): SharedChunkMaterials {
  const road = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const dash = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const building = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.04,
  });

  const water = new THREE.MeshStandardMaterial({
    color: 0xa4cde6,
    roughness: 0.28,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });

  return {
    road,
    dash,
    building,
    water,
    dispose: () => {
      road.dispose();
      dash.dispose();
      building.dispose();
      water.dispose();
    },
  };
}

const HEX_SIDES = 6;
const HEX_COS = new Float32Array(HEX_SIDES);
const HEX_SIN = new Float32Array(HEX_SIDES);
for (let i = 0; i < HEX_SIDES; i++) {
  const a = (i / HEX_SIDES) * Math.PI * 2;
  HEX_COS[i] = Math.cos(a);
  HEX_SIN[i] = Math.sin(a);
}

const _tmpColor = new THREE.Color();
const YELLOW_DASH_COLOR = new THREE.Color(0xf4c542);
const WHITE_DASH_COLOR = new THREE.Color(0xf1f5f9);

function pushUpTriColored(
  pos: number[],
  norm: number[],
  col: number[],
  y: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  r: number,
  g: number,
  b: number,
): void {
  const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  if (crossY >= 0) {
    pos.push(ax, y, az, bx, y, bz, cx, y, cz);
  } else {
    pos.push(ax, y, az, cx, y, cz, bx, y, bz);
  }
  norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  col.push(r, g, b, r, g, b, r, g, b);
}

function appendRoadToArrays(
  road: ParsedRoad,
  originX: number,
  originZ: number,
  pos: number[],
  norm: number[],
  col: number[],
  dashPos: number[],
  dashNorm: number[],
  dashCol: number[],
): void {
  const pts = road.points;
  if (pts.length < 2) return;

  const style = ROAD_TIER_STYLES[road.tier];
  const halfW = road.width * 0.5;
  // Always read live elevation from ROAD_TIER_STYLES so cached chunks gain cleaner Y-ramp separation without re-importing
  const y = style.y;

  _tmpColor.setHex(style.color);
  const rr = _tmpColor.r;
  const rg = _tmpColor.g;
  const rb = _tmpColor.b;

  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x - originX;
    const az = pts[i].z - originZ;
    const bx = pts[i + 1].x - originX;
    const bz = pts[i + 1].z - originZ;
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    const nx = (-dz / len) * halfW;
    const nz = (dx / len) * halfW;

    const alx = ax - nx;
    const alz = az - nz;
    const arx = ax + nx;
    const arz = az + nz;
    const blx = bx - nx;
    const blz = bz - nz;
    const brx = bx + nx;
    const brz = bz + nz;

    pushUpTriColored(pos, norm, col, y, alx, alz, arx, arz, brx, brz, rr, rg, rb);
    pushUpTriColored(pos, norm, col, y, alx, alz, brx, brz, blx, blz, rr, rg, rb);

    // Tangent-aligned dashed centerline markings
    if (style.dashColor !== 'none' && style.dashLength > 0 && len >= style.dashLength * 0.6) {
      const ux = dx / len;
      const uz = dz / len;
      const dHalfW = style.dashWidth * 0.5;
      const dnx = -uz * dHalfW;
      const dnz = ux * dHalfW;
      const cycle = style.dashLength + style.gapLength;
      const margin = Math.min(1.5, len * 0.15);
      const limit = len - margin;
      const dy = y + 0.015;

      const dc = style.dashColor === 'yellow' ? YELLOW_DASH_COLOR : WHITE_DASH_COLOR;
      let cursor = margin;
      while (cursor < limit) {
        const end = Math.min(cursor + style.dashLength, limit);
        if (end - cursor >= 0.8) {
          const sx = ax + ux * cursor;
          const sz = az + uz * cursor;
          const ex = ax + ux * end;
          const ez = az + uz * end;

          pushUpTriColored(
            dashPos,
            dashNorm,
            dashCol,
            dy,
            sx - dnx,
            sz - dnz,
            sx + dnx,
            sz + dnz,
            ex + dnx,
            ez + dnz,
            dc.r,
            dc.g,
            dc.b,
          );
          pushUpTriColored(
            dashPos,
            dashNorm,
            dashCol,
            dy,
            sx - dnx,
            sz - dnz,
            ex + dnx,
            ez + dnz,
            ex - dnx,
            ez - dnz,
            dc.r,
            dc.g,
            dc.b,
          );
        }
        cursor += cycle;
      }
    }
  }

  // 6-sided hexagonal disc joint at every connected vertex (exact same y, upward +Y normal)
  for (let i = 0; i < pts.length; i++) {
    const px = pts[i].x - originX;
    const pz = pts[i].z - originZ;
    for (let s = 0; s < HEX_SIDES; s++) {
      const next = (s + 1) % HEX_SIDES;
      const ax = px + HEX_COS[s] * halfW;
      const az = pz + HEX_SIN[s] * halfW;
      const bx = px + HEX_COS[next] * halfW;
      const bz = pz + HEX_SIN[next] * halfW;
      pushUpTriColored(pos, norm, col, y, px, pz, ax, az, bx, bz, rr, rg, rb);
    }
  }
}

function signedAreaXZ(pts: readonly Point2D[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    a += p0.x * p1.z - p1.x * p0.z;
  }
  return a * 0.5;
}

function appendBuildingToArrays(
  b: ParsedBuilding,
  originX: number,
  originZ: number,
  pos: number[],
  norm: number[],
  col: number[],
): void {
  const fp = b.footprint;
  const n = fp.length;
  if (n < 3) return;

  const h = b.height;
  // Architectural limestone/slate height-based shading (no castShadow needed for huge cities)
  const t = Math.min(1, Math.max(0, (h - 10) / 160));
  const roofR = 0.87 + t * 0.08;
  const roofG = 0.89 + t * 0.07;
  const roofB = 0.92 + t * 0.05;

  // Slightly darker side facades for instant crisp 3D massing even without per-building shadows/edges
  const wallR = roofR * 0.91;
  const wallG = roofG * 0.91;
  const wallB = roofB * 0.92;

  // Pre-subtract chunk origin in double precision so Float32Array values stay tightly centered
  const localFp: Point2D[] = new Array(n);
  for (let i = 0; i < n; i++) {
    localFp[i] = { x: fp[i].x - originX, z: fp[i].z - originZ };
  }

  // Ensure outward-facing wall normals regardless of CW/CCW OSM ring ordering
  const isCW = signedAreaXZ(localFp) > 0;

  // 1) Side walls (quads directly written to Float32Array source)
  for (let i = 0; i < n; i++) {
    const a = localFp[i];
    const c = localFp[(i + 1) % n];
    const dx = c.x - a.x;
    const dz = c.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) continue;

    // Outward normal in XZ
    const nx = isCW ? dz / len : -dz / len;
    const nz = isCW ? -dx / len : dx / len;

    // Slight directional contrast across wall orientations
    const shade = 0.92 + 0.08 * Math.max(-1, Math.min(1, nx * 0.65 + nz * 0.55));
    const wr = wallR * shade;
    const wg = wallG * shade;
    const wb = wallB * shade;

    // Two triangles facing outward along (nx, 0, nz)
    const v0x = a.x;
    const v0z = a.z;
    const v1x = c.x;
    const v1z = c.z;

    if (isCW) {
      pos.push(v0x, 0, v0z, v0x, h, v0z, v1x, h, v1z);
      pos.push(v0x, 0, v0z, v1x, h, v1z, v1x, 0, v1z);
    } else {
      pos.push(v0x, 0, v0z, v1x, h, v1z, v0x, h, v0z);
      pos.push(v0x, 0, v0z, v1x, 0, v1z, v1x, h, v1z);
    }

    for (let k = 0; k < 6; k++) {
      norm.push(nx, 0, nz);
      col.push(wr, wg, wb);
    }
  }

  // 2) Roof cap (earcut triangulation using Vector2(x, -z) anti-mirroring)
  const contour = localFp.map((p) => new THREE.Vector2(p.x, -p.z));
  let tris: number[][];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }

  for (let i = 0; i < tris.length; i++) {
    const tri = tris[i];
    const p0 = localFp[tri[0]];
    const p1 = localFp[tri[1]];
    const p2 = localFp[tri[2]];
    if (!p0 || !p1 || !p2) continue;
    pushUpTriColored(pos, norm, col, h, p0.x, p0.z, p1.x, p1.z, p2.x, p2.z, roofR, roofG, roofB);
  }
}

function appendWaterToArrays(
  water: ParsedWater,
  originX: number,
  originZ: number,
  pos: number[],
  norm: number[],
): void {
  const poly = water.polygon;
  if (poly.length < 3) return;
  const localPoly: Point2D[] = new Array(poly.length);
  for (let i = 0; i < poly.length; i++) {
    localPoly[i] = { x: poly[i].x - originX, z: poly[i].z - originZ };
  }
  const contour = localPoly.map((p) => new THREE.Vector2(p.x, -p.z));
  let tris: number[][];
  try {
    tris = THREE.ShapeUtils.triangulateShape(contour, []);
  } catch {
    return;
  }
  const y = 0.01;
  for (let i = 0; i < tris.length; i++) {
    const tri = tris[i];
    const a = localPoly[tri[0]];
    const b = localPoly[tri[1]];
    const c = localPoly[tri[2]];
    if (!a || !b || !c) continue;
    const crossY = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (crossY >= 0) {
      pos.push(a.x, y, a.z, b.x, y, b.z, c.x, y, c.z);
    } else {
      pos.push(a.x, y, a.z, c.x, y, c.z, b.x, y, b.z);
    }
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
}

function createBufferGeometryFromArrays(
  pos: number[],
  norm: number[],
  col?: number[],
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(norm), 3));
  if (col) {
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  }
  geo.computeBoundingSphere();
  return geo;
}

export interface BuiltChunkGroup {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Builds one 400m x 400m spatial chunk directly into compact Float32Array BufferGeometries
 * in local coordinates relative to `(chunkCenterX, chunkCenterZ)` for floating-origin precision:
 * - Roads: segment quads + 6-sided hex disc joints (1 draw call per chunk)
 * - Dashes: yellow & white tangent-aligned dashes (1 draw call per chunk)
 * - Buildings: bevel-free extruded Float32Array mesh, castShadow disabled (1 draw call per chunk)
 * - Water: flat triangulated polygons at y = 0.01 (1 draw call per chunk)
 */
export function buildChunkMeshGroup(
  chunk: ChunkData,
  materials: SharedChunkMaterials,
): BuiltChunkGroup {
  const group = new THREE.Group();
  group.name = `chunk-${chunk.key}`;

  const chunkCenterX = (chunk.cx + 0.5) * CHUNK_SIZE;
  const chunkCenterZ = (chunk.cz + 0.5) * CHUNK_SIZE;
  group.userData.chunkCenterX = chunkCenterX;
  group.userData.chunkCenterZ = chunkCenterZ;

  const geometries: THREE.BufferGeometry[] = [];

  if (chunk.waters.length > 0) {
    const wPos: number[] = [];
    const wNorm: number[] = [];
    for (const w of chunk.waters) {
      appendWaterToArrays(w, chunkCenterX, chunkCenterZ, wPos, wNorm);
    }
    if (wPos.length > 0) {
      const geo = createBufferGeometryFromArrays(wPos, wNorm);
      const mesh = new THREE.Mesh(geo, materials.water);
      mesh.receiveShadow = true;
      mesh.name = `chunk-water-${chunk.key}`;
      group.add(mesh);
      geometries.push(geo);
    }
  }

  if (chunk.roads.length > 0) {
    const rPos: number[] = [];
    const rNorm: number[] = [];
    const rCol: number[] = [];
    const dPos: number[] = [];
    const dNorm: number[] = [];
    const dCol: number[] = [];

    for (const road of chunk.roads) {
      appendRoadToArrays(road, chunkCenterX, chunkCenterZ, rPos, rNorm, rCol, dPos, dNorm, dCol);
    }

    if (rPos.length > 0) {
      const rGeo = createBufferGeometryFromArrays(rPos, rNorm, rCol);
      const rMesh = new THREE.Mesh(rGeo, materials.road);
      rMesh.receiveShadow = true;
      rMesh.name = `chunk-roads-${chunk.key}`;
      group.add(rMesh);
      geometries.push(rGeo);
    }

    if (dPos.length > 0) {
      const dGeo = createBufferGeometryFromArrays(dPos, dNorm, dCol);
      const dMesh = new THREE.Mesh(dGeo, materials.dash);
      dMesh.name = `chunk-dashes-${chunk.key}`;
      group.add(dMesh);
      geometries.push(dGeo);
    }
  }

  if (chunk.buildings.length > 0) {
    const bPos: number[] = [];
    const bNorm: number[] = [];
    const bCol: number[] = [];
    for (const b of chunk.buildings) {
      appendBuildingToArrays(b, chunkCenterX, chunkCenterZ, bPos, bNorm, bCol);
    }
    if (bPos.length > 0) {
      const bGeo = createBufferGeometryFromArrays(bPos, bNorm, bCol);
      const bMesh = new THREE.Mesh(bGeo, materials.building);
      // Explicitly disable castShadow on large streamed city chunks to preserve 60 FPS
      bMesh.castShadow = false;
      bMesh.receiveShadow = true;
      bMesh.name = `chunk-buildings-${chunk.key}`;
      group.add(bMesh);
      geometries.push(bGeo);
    }
  }

  return {
    group,
    dispose: () => {
      for (const g of geometries) {
        g.dispose();
      }
    },
  };
}
