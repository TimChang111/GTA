import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_TIER_STYLES } from '../core/cities';
import { worldToShapePoint } from '../core/geo';
import type { ParsedBuilding, ParsedCityData, ParsedRoad, ParsedWater, RoadTier } from '../core/types';

export interface BuiltCityScene {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Ensures a BufferGeometry is non-indexed and strictly has (position, normal) attributes
 * (plus optional color if requested) so BufferGeometryUtils.mergeGeometries never fails.
 */
function normalizeForMerge(
  input: THREE.BufferGeometry,
  color?: THREE.Color,
): THREE.BufferGeometry {
  const geo = input.index ? input.toNonIndexed() : input;
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  // Remove extraneous attributes (uv, uv1, tangent) so all merged parts share exact attribute layout
  for (const key of Object.keys(geo.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'color') {
      geo.deleteAttribute(key);
    }
  }
  if (color) {
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  } else if (geo.attributes.color) {
    geo.deleteAttribute('color');
  }
  return geo;
}

/**
 * Builds one road from independent rectangular Segment Quads (zero miter twist/pinch)
 * plus flat CircleGeometry disc joints (diameter = road.width) at every connected node
 * on the exact same y elevation so sharp corners and intersections stay perfectly smooth.
 */
function buildRoadRibbonGeometry(road: ParsedRoad): THREE.BufferGeometry | null {
  const pts = road.points;
  if (pts.length < 2) return null;

  const halfW = road.width * 0.5;
  const y = road.y;
  const parts: THREE.BufferGeometry[] = [];
  const quadPositions: number[] = [];

  const pushQuadTri = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
  ) => {
    // Verify signed area in XZ so (v1 - v0) x (v2 - v0) always has +Y > 0 (front-facing from above)
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (crossY >= 0) {
      quadPositions.push(ax, y, az, bx, y, bz, cx, y, cz);
    } else {
      quadPositions.push(ax, y, az, cx, y, cz, bx, y, bz);
    }
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    // Segment-local right-hand perpendicular in XZ
    const nx = (-dz / len) * halfW;
    const nz = (dx / len) * halfW;

    const alx = a.x - nx;
    const alz = a.z - nz;
    const arx = a.x + nx;
    const arz = a.z + nz;

    const blx = b.x - nx;
    const blz = b.z - nz;
    const brx = b.x + nx;
    const brz = b.z + nz;

    pushQuadTri(alx, alz, arx, arz, brx, brz);
    pushQuadTri(alx, alz, brx, brz, blx, blz);
  }

  if (quadPositions.length === 0) return null;

  const quadGeo = new THREE.BufferGeometry();
  const posArr = new Float32Array(quadPositions);
  const normArr = new Float32Array(quadPositions.length);
  for (let i = 1; i < normArr.length; i += 3) {
    normArr[i] = 1;
  }
  quadGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  quadGeo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  parts.push(quadGeo);

  // Add CircleGeometry disc joint (diameter = road.width) at every connected vertex at the exact same y
  const jointSegments = 14;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const disc = new THREE.CircleGeometry(halfW, jointSegments);
    disc.rotateX(-Math.PI / 2);
    disc.translate(p.x, y, p.z);
    const normalizedDisc = normalizeForMerge(disc);
    if (normalizedDisc !== disc) disc.dispose();
    parts.push(normalizedDisc);
  }

  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged ?? null;
}

/**
 * Generates dashed centerline markings along a road polyline.
 */
function buildRoadDashesGeometry(road: ParsedRoad): THREE.BufferGeometry | null {
  const style = ROAD_TIER_STYLES[road.tier];
  if (style.dashColor === 'none' || style.dashLength <= 0) return null;

  const pts = road.points;
  if (pts.length < 2) return null;

  const y = road.y + 0.01;
  const halfW = style.dashWidth * 0.5;
  const cycle = style.dashLength + style.gapLength;
  const positions: number[] = [];

  const pushUpTri = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
  ) => {
    const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (crossY >= 0) {
      positions.push(ax, y, az, bx, y, bz, cx, y, cz);
    } else {
      positions.push(ax, y, az, cx, y, cz, bx, y, bz);
    }
  };

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < style.dashLength * 0.6) continue;

    const ux = dx / segLen;
    const uz = dz / segLen;
    const nx = -uz * halfW;
    const nz = ux * halfW;

    // Leave tiny margin at segment ends so dashes look neat near intersections
    let cursor = Math.min(1.5, segLen * 0.15);
    const limit = segLen - Math.min(1.5, segLen * 0.15);

    while (cursor < limit) {
      const end = Math.min(cursor + style.dashLength, limit);
      if (end - cursor >= 0.8) {
        const sx = a.x + ux * cursor;
        const sz = a.z + uz * cursor;
        const ex = a.x + ux * end;
        const ez = a.z + uz * end;

        const slx = sx - nx;
        const slz = sz - nz;
        const srx = sx + nx;
        const srz = sz + nz;
        const elx = ex - nx;
        const elz = ez - nz;
        const erx = ex + nx;
        const erz = ez + nz;

        pushUpTri(slx, slz, srx, srz, erx, erz);
        pushUpTri(slx, slz, erx, erz, elx, elz);
      }
      cursor += cycle;
    }
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  const posArr = new Float32Array(positions);
  const normArr = new Float32Array(positions.length);
  for (let i = 1; i < normArr.length; i += 3) {
    normArr[i] = 1;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  return geo;
}

/**
 * Extrudes a building footprint using anti-mirrored Shape(x, -z) + rotateX(-PI/2)
 * so every extruded vertex aligns 1:1 with road (x, z) coordinates.
 */
function buildSingleBuildingGeometry(building: ParsedBuilding): THREE.BufferGeometry | null {
  const fp = building.footprint;
  if (fp.length < 3) return null;

  const shape = new THREE.Shape();
  const p0 = worldToShapePoint(fp[0].x, fp[0].z);
  shape.moveTo(p0.sx, p0.sy);
  for (let i = 1; i < fp.length; i++) {
    const p = worldToShapePoint(fp[i].x, fp[i].z);
    shape.lineTo(p.sx, p.sy);
  }
  shape.closePath();

  try {
    const raw = new THREE.ExtrudeGeometry(shape, {
      depth: building.height,
      bevelEnabled: false,
      steps: 1,
      curveSegments: 1,
    });
    raw.rotateX(-Math.PI / 2);

    // Subtle height-based architectural greyscale tint (light cool white to warm limestone grey)
    const t = Math.min(1, Math.max(0, (building.height - 10) / 160));
    const tone = new THREE.Color().setRGB(
      0.86 + t * 0.09,
      0.88 + t * 0.08,
      0.91 + t * 0.06,
    );
    const normalized = normalizeForMerge(raw, tone);
    if (normalized !== raw) raw.dispose();
    return normalized;
  } catch {
    return null;
  }
}

/**
 * Builds a flat water polygon geometry at y = 0.01 using the exact same anti-mirrored projection.
 */
function buildSingleWaterGeometry(water: ParsedWater): THREE.BufferGeometry | null {
  const poly = water.polygon;
  if (poly.length < 3) return null;

  const shape = new THREE.Shape();
  const p0 = worldToShapePoint(poly[0].x, poly[0].z);
  shape.moveTo(p0.sx, p0.sy);
  for (let i = 1; i < poly.length; i++) {
    const p = worldToShapePoint(poly[i].x, poly[i].z);
    shape.lineTo(p.sx, p.sy);
  }
  shape.closePath();

  try {
    const raw = new THREE.ShapeGeometry(shape, 1);
    raw.rotateX(-Math.PI / 2);
    raw.translate(0, 0.01, 0);
    const normalized = normalizeForMerge(raw);
    if (normalized !== raw) raw.dispose();
    return normalized;
  } catch {
    return null;
  }
}

/**
 * Builds and merges all city roads, lane markings, extruded buildings + edge outlines, and water meshes.
 */
export function buildCityMeshes(cityData: ParsedCityData): BuiltCityScene {
  const group = new THREE.Group();
  group.name = 'osm-city-root';

  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const materialsToDispose: THREE.Material[] = [];

  // 1. Water Layer (y = 0.01)
  const waterGeos: THREE.BufferGeometry[] = [];
  for (const w of cityData.waters) {
    const g = buildSingleWaterGeometry(w);
    if (g) waterGeos.push(g);
  }
  if (waterGeos.length > 0) {
    const mergedWater = BufferGeometryUtils.mergeGeometries(waterGeos, false);
    waterGeos.forEach((g) => g.dispose());
    if (mergedWater) {
      mergedWater.computeBoundingSphere();
      const waterMat = new THREE.MeshStandardMaterial({
        color: 0xa4cde6,
        roughness: 0.28,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const waterMesh = new THREE.Mesh(mergedWater, waterMat);
      waterMesh.receiveShadow = true;
      waterMesh.name = 'osm-water';
      group.add(waterMesh);
      geometriesToDispose.push(mergedWater);
      materialsToDispose.push(waterMat);
    }
  }

  // 2. Roads (merged per tier -> 6 draw calls max) + Centerline Dashes (yellow & white -> 2 draw calls)
  const tierBuckets: Record<RoadTier, THREE.BufferGeometry[]> = {
    motorway: [],
    primary: [],
    secondary: [],
    tertiary: [],
    residential: [],
    service: [],
  };
  const yellowDashes: THREE.BufferGeometry[] = [];
  const whiteDashes: THREE.BufferGeometry[] = [];

  for (const road of cityData.roads) {
    const ribbon = buildRoadRibbonGeometry(road);
    if (ribbon) tierBuckets[road.tier].push(ribbon);

    const style = ROAD_TIER_STYLES[road.tier];
    if (style.dashColor !== 'none') {
      const dash = buildRoadDashesGeometry(road);
      if (dash) {
        if (style.dashColor === 'yellow') yellowDashes.push(dash);
        else whiteDashes.push(dash);
      }
    }
  }

  const orderedTiers: RoadTier[] = [
    'service',
    'residential',
    'tertiary',
    'secondary',
    'primary',
    'motorway',
  ];

  for (const tier of orderedTiers) {
    const bucket = tierBuckets[tier];
    if (bucket.length === 0) continue;
    const merged = BufferGeometryUtils.mergeGeometries(bucket, false);
    bucket.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();

    const style = ROAD_TIER_STYLES[tier];
    const mat = new THREE.MeshStandardMaterial({
      color: style.color,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    mesh.name = `osm-roads-${tier}`;
    group.add(mesh);
    geometriesToDispose.push(merged);
    materialsToDispose.push(mat);
  }

  // Yellow Centerlines (motorway / trunk / primary)
  if (yellowDashes.length > 0) {
    const mergedYellow = BufferGeometryUtils.mergeGeometries(yellowDashes, false);
    yellowDashes.forEach((g) => g.dispose());
    if (mergedYellow) {
      mergedYellow.computeBoundingSphere();
      const yellowMat = new THREE.MeshBasicMaterial({
        color: 0xf4c542,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const yellowMesh = new THREE.Mesh(mergedYellow, yellowMat);
      yellowMesh.name = 'osm-dashes-yellow';
      group.add(yellowMesh);
      geometriesToDispose.push(mergedYellow);
      materialsToDispose.push(yellowMat);
    }
  }

  // White Centerlines (secondary / tertiary / residential)
  if (whiteDashes.length > 0) {
    const mergedWhite = BufferGeometryUtils.mergeGeometries(whiteDashes, false);
    whiteDashes.forEach((g) => g.dispose());
    if (mergedWhite) {
      mergedWhite.computeBoundingSphere();
      const whiteMat = new THREE.MeshBasicMaterial({
        color: 0xf1f5f9,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const whiteMesh = new THREE.Mesh(mergedWhite, whiteMat);
      whiteMesh.name = 'osm-dashes-white';
      group.add(whiteMesh);
      geometriesToDispose.push(mergedWhite);
      materialsToDispose.push(whiteMat);
    }
  }

  // 3. Buildings (merged into 1 solid mesh + 1 crisp architectural edge outline mesh)
  const buildingGeos: THREE.BufferGeometry[] = [];
  for (const b of cityData.buildings) {
    const g = buildSingleBuildingGeometry(b);
    if (g) buildingGeos.push(g);
  }
  if (buildingGeos.length > 0) {
    const mergedBuildings = BufferGeometryUtils.mergeGeometries(buildingGeos, false);
    buildingGeos.forEach((g) => g.dispose());
    if (mergedBuildings) {
      mergedBuildings.computeBoundingSphere();
      const buildingMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.05,
      });
      const buildingMesh = new THREE.Mesh(mergedBuildings, buildingMat);
      buildingMesh.castShadow = true;
      buildingMesh.receiveShadow = true;
      buildingMesh.name = 'osm-buildings';
      group.add(buildingMesh);
      geometriesToDispose.push(mergedBuildings);
      materialsToDispose.push(buildingMat);

      // Crisp architectural pale-slate edges for instant 3D massing & depth readability
      const edgesGeo = new THREE.EdgesGeometry(mergedBuildings, 24);
      const edgesMat = new THREE.LineBasicMaterial({
        color: 0x8e9bad,
        transparent: true,
        opacity: 0.78,
      });
      const edgesLines = new THREE.LineSegments(edgesGeo, edgesMat);
      edgesLines.name = 'osm-building-edges';
      group.add(edgesLines);
      geometriesToDispose.push(edgesGeo);
      materialsToDispose.push(edgesMat);
    }
  }

  return {
    group,
    dispose: () => {
      geometriesToDispose.forEach((g) => g.dispose());
      materialsToDispose.forEach((m) => m.dispose());
    },
  };
}
