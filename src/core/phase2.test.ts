import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCollidersFromBuildings, resolveBuildingCollisions } from './collision';
import {
  TELEPORT_HUBS,
  findNearestMainRoadSpawnAt,
  isLatLonWithinBounds,
  parseGeoBoundsFromCityName,
} from './teleport';

test('parseGeoBoundsFromCityName parses planet OSM bounding box accurately', () => {
  const bounds = parseGeoBoundsFromCityName('planet_102.366,27.272_113.134,33.178.osm');
  assert.ok(bounds);
  assert.equal(bounds.minLon, 102.366);
  assert.equal(bounds.maxLon, 113.134);
  assert.equal(bounds.minLat, 27.272);
  assert.equal(bounds.maxLat, 33.178);

  // All 4 requested urban hubs fall inside the user's cached planet file bounds
  for (const hub of TELEPORT_HUBS) {
    assert.equal(
      isLatLonWithinBounds(hub.lat, hub.lon, bounds),
      true,
      `Expected ${hub.name} to be inside planet bounds`,
    );
  }

  // Beijing is outside this Southwest/Central China extract
  assert.equal(isLatLonWithinBounds(39.9087, 116.4605, bounds), false);
});

test('resolveBuildingCollisions pushes vehicle out of wall and slides tangentially', () => {
  const colliders = buildCollidersFromBuildings([
    {
      id: 1,
      name: '高樓',
      height: 40,
      areaSqm: 400,
      footprint: [
        { x: 10, z: 0 },
        { x: 30, z: 0 },
        { x: 30, z: 20 },
        { x: 10, z: 20 },
      ],
    },
  ]);

  // Vehicle approaching west face (x=10) at an angle with speed vx=20, vz=10
  const hit = resolveBuildingCollisions(9.1, 10, 20, 10, colliders, 1.65);
  assert.equal(hit.collided, true);
  assert.ok(hit.x <= 10 - 1.65, `Expected pushed west of wall, got x=${hit.x}`);
  assert.ok(hit.vx <= 0.01, `Expected inward X velocity blocked/reflected, got vx=${hit.vx}`);
  assert.ok(hit.vz > 4, `Expected smooth tangential slide along +Z, got vz=${hit.vz}`);
  assert.ok(hit.impactStrength > 0.5);

  // Deep inside building fallback pushes car cleanly outside
  const inside = resolveBuildingCollisions(11.5, 10, 5, 0, colliders, 1.65);
  assert.equal(inside.collided, true);
  assert.ok(inside.x <= 10 - 1.65);
});

test('findNearestMainRoadSpawnAt prefers named main road and aligns heading', () => {
  const pose = findNearestMainRoadSpawnAt(100, 200, [
    {
      roadId: 1,
      name: '',
      tier: 'service',
      tierLabelZh: '巷弄',
      width: 3.5,
      isMainRoad: false,
      ax: 100,
      az: 180,
      bx: 100,
      bz: 220,
      dx: 0,
      dz: 40,
      lengthSq: 1600,
      length: 40,
    },
    {
      roadId: 2,
      name: '解放碑大道',
      tier: 'primary',
      tierLabelZh: '主幹道',
      width: 14,
      isMainRoad: true,
      ax: 80,
      az: 208,
      bx: 140,
      bz: 208,
      dx: 60,
      dz: 0,
      lengthSq: 3600,
      length: 60,
    },
  ]);

  assert.ok(pose);
  assert.equal(pose.roadName, '解放碑大道');
  assert.ok(Math.abs(pose.heading - Math.PI / 2) < 1e-4);
  assert.ok(Math.abs(pose.x - 100) < 1e-4);
  assert.ok(Math.abs(pose.z - 208) < 1e-4);
});
