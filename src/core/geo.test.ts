import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ROAD_TIER_STYLES } from './cities';
import { SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE } from './fallbackData';
import {
  classifyRoadTier,
  computePolygonArea2D,
  findNearestRoad,
  parseOverpassData,
  projectLatLon,
  resolveBuildingHeight,
  worldToShapePoint,
} from './geo';

test('projectLatLon uses exact planar projection formula with origin at (0,0)', () => {
  const lat0 = 31.2397;
  const lon0 = 121.4998;

  const origin = projectLatLon(lat0, lon0, lat0, lon0);
  assert.equal(origin.x, 0);
  assert.equal(origin.z, 0);

  // Moving North (+lat) must map to negative Z; moving East (+lon) must map to positive X
  const northEast = projectLatLon(lat0 + 0.001, lon0 + 0.001, lat0, lon0);
  const expectedX = 0.001 * 111320 * Math.cos((lat0 * Math.PI) / 180);
  const expectedZ = -0.001 * 110540;
  assert.ok(Math.abs(northEast.x - expectedX) < 1e-6);
  assert.ok(Math.abs(northEast.z - expectedZ) < 1e-6);
  assert.ok(northEast.x > 0, 'East should be +X');
  assert.ok(northEast.z < 0, 'North should be -Z');
});

test('ExtrudeGeometry with worldToShapePoint + rotateX(-PI/2) prevents North-South mirroring', () => {
  // Define a building footprint strictly in the North-East quadrant: x in [100, 140], z in [-250, -200]
  const footprint = [
    { x: 100, z: -200 },
    { x: 140, z: -200 },
    { x: 140, z: -250 },
    { x: 100, z: -250 },
  ];

  const shape = new THREE.Shape();
  const p0 = worldToShapePoint(footprint[0].x, footprint[0].z);
  shape.moveTo(p0.sx, p0.sy);
  for (let i = 1; i < footprint.length; i++) {
    const p = worldToShapePoint(footprint[i].x, footprint[i].z);
    shape.lineTo(p.sx, p.sy);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: 32, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();

  const box = geo.boundingBox!;
  assert.ok(Math.abs(box.min.x - 100) < 1e-4, `Expected min.x=100, got ${box.min.x}`);
  assert.ok(Math.abs(box.max.x - 140) < 1e-4, `Expected max.x=140, got ${box.max.x}`);
  assert.ok(Math.abs(box.min.y - 0) < 1e-4, `Expected min.y=0, got ${box.min.y}`);
  assert.ok(Math.abs(box.max.y - 32) < 1e-4, `Expected max.y=32, got ${box.max.y}`);
  // CRITICAL: z must stay in [-250, -200], NOT mirrored to [+200, +250]!
  assert.ok(Math.abs(box.min.z - -250) < 1e-4, `Expected min.z=-250, got ${box.min.z}`);
  assert.ok(Math.abs(box.max.z - -200) < 1e-4, `Expected max.z=-200, got ${box.max.z}`);
  geo.dispose();
});

test('road tiers have expected widths and strictly ordered Y elevations to avoid Z-fighting', () => {
  assert.equal(classifyRoadTier('motorway'), 'motorway');
  assert.equal(classifyRoadTier('trunk'), 'motorway');
  assert.equal(classifyRoadTier('primary'), 'primary');
  assert.equal(classifyRoadTier('secondary'), 'secondary');
  assert.equal(classifyRoadTier('tertiary'), 'tertiary');
  assert.equal(classifyRoadTier('residential'), 'residential');
  assert.equal(classifyRoadTier('unclassified'), 'residential');
  assert.equal(classifyRoadTier('service'), 'service');
  assert.equal(classifyRoadTier('footway'), 'service');

  assert.equal(ROAD_TIER_STYLES.motorway.width, 18);
  assert.equal(ROAD_TIER_STYLES.motorway.y, 0.215);
  assert.equal(ROAD_TIER_STYLES.primary.width, 14);
  assert.equal(ROAD_TIER_STYLES.primary.y, 0.18);
  assert.equal(ROAD_TIER_STYLES.secondary.width, 11);
  assert.equal(ROAD_TIER_STYLES.secondary.y, 0.145);
  assert.equal(ROAD_TIER_STYLES.tertiary.width, 8);
  assert.equal(ROAD_TIER_STYLES.tertiary.y, 0.11);
  assert.equal(ROAD_TIER_STYLES.residential.width, 6);
  assert.equal(ROAD_TIER_STYLES.residential.y, 0.075);
  assert.equal(ROAD_TIER_STYLES.service.width, 3.5);
  assert.equal(ROAD_TIER_STYLES.service.y, 0.04);
});

test('resolveBuildingHeight respects height tag, building:levels * 3.2m, and 10m-45m fallback', () => {
  assert.equal(resolveBuildingHeight({ height: '128 m' }, 500, 1).height, 128);
  assert.equal(resolveBuildingHeight({ 'building:levels': '10' }, 500, 2).height, 32);

  const smallFallback = resolveBuildingHeight({ building: 'yes' }, 60, 100).height;
  const largeFallback = resolveBuildingHeight({ building: 'yes' }, 4000, 101).height;
  assert.ok(smallFallback >= 10 && smallFallback <= 45);
  assert.ok(largeFallback >= 10 && largeFallback <= 45);
  assert.ok(largeFallback > smallFallback);
});

test('computePolygonArea2D returns exact rectangle area', () => {
  const area = computePolygonArea2D([
    { x: 0, z: 0 },
    { x: 20, z: 0 },
    { x: 20, z: 15 },
    { x: 0, z: 15 },
  ]);
  assert.equal(area, 300);
});

test('parseOverpassData spawns vehicle on nearest center main road and resolves real Chinese road names', () => {
  const parsed = parseOverpassData(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE, 31.2397, 121.4998);
  assert.ok(parsed.stats.roadCount >= 10);
  assert.ok(parsed.stats.buildingCount >= 15);
  assert.ok(parsed.stats.waterCount >= 2);
  assert.ok(parsed.spawn.roadName.length > 0);
  assert.equal(parsed.spawn.roadName, '世纪大道');

  const nearestAtSpawn = findNearestRoad(parsed.spawn.x, parsed.spawn.z, parsed.roadSegments);
  assert.equal(nearestAtSpawn.name, '世纪大道');
  assert.equal(nearestAtSpawn.distance, 0);
});

test('all 4 offline fallback city datasets have zero buildings overlapping road corridors', async () => {
  const { CITY_PRESETS } = await import('./cities');
  const { getOfflineFallbackForCoords } = await import('./fallbackData');

  const segDist = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    cx: number,
    cz: number,
    dx: number,
    dz: number,
  ) => {
    const ptSeg = (px: number, pz: number, x1: number, z1: number, x2: number, z2: number) => {
      const ex = x2 - x1;
      const ez = z2 - z1;
      const l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * ex + (pz - z1) * ez) / l2)) : 0;
      return Math.hypot(px - (x1 + ex * t), pz - (z1 + ez * t));
    };
    const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) =>
      (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
    const d1 = cross(cx, cz, dx, dz, ax, az);
    const d2 = cross(cx, cz, dx, dz, bx, bz);
    const d3 = cross(ax, az, bx, bz, cx, cz);
    const d4 = cross(ax, az, bx, bz, dx, dz);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
      return 0;
    }
    return Math.min(
      ptSeg(ax, az, cx, cz, dx, dz),
      ptSeg(bx, bz, cx, cz, dx, dz),
      ptSeg(cx, cz, ax, az, bx, bz),
      ptSeg(dx, dz, ax, az, bx, bz),
    );
  };

  for (const city of CITY_PRESETS) {
    const fb = getOfflineFallbackForCoords(city.lat, city.lon);
    assert.ok(fb, `Missing offline fallback for ${city.name}`);
    const parsed = parseOverpassData(fb.data, fb.lat, fb.lon);

    for (const b of parsed.buildings) {
      for (const r of parsed.roads) {
        let minD = Infinity;
        for (let i = 0; i < r.points.length - 1; i++) {
          const ra = r.points[i];
          const rb = r.points[i + 1];
          for (let j = 0; j < b.footprint.length; j++) {
            const ba = b.footprint[j];
            const bb = b.footprint[(j + 1) % b.footprint.length];
            minD = Math.min(minD, segDist(ra.x, ra.z, rb.x, rb.z, ba.x, ba.z, bb.x, bb.z));
          }
        }
        assert.ok(
          minD >= r.width * 0.5,
          `${fb.name}: building ${b.id} (${b.name}) overlaps road ${r.id} (${r.name}), minD=${minD.toFixed(1)} < ${r.width * 0.5}`,
        );
      }
    }
  }
});
