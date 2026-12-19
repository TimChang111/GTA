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
  assert.equal(ROAD_TIER_STYLES.motorway.y, 0.14);
  assert.equal(ROAD_TIER_STYLES.primary.width, 14);
  assert.equal(ROAD_TIER_STYLES.primary.y, 0.12);
  assert.equal(ROAD_TIER_STYLES.secondary.width, 11);
  assert.equal(ROAD_TIER_STYLES.secondary.y, 0.10);
  assert.equal(ROAD_TIER_STYLES.tertiary.width, 8);
  assert.equal(ROAD_TIER_STYLES.tertiary.y, 0.08);
  assert.equal(ROAD_TIER_STYLES.residential.width, 6);
  assert.equal(ROAD_TIER_STYLES.residential.y, 0.06);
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
