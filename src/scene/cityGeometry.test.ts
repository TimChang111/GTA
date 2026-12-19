import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE } from '../core/fallbackData';
import { parseOverpassData } from '../core/geo';
import { buildCityMeshes } from './cityGeometry';

test('all road ribbon and centerline dash triangles have upward-facing +Y winding (never backface-culled)', () => {
  const parsed = parseOverpassData(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE, 31.2397, 121.4998);
  const built = buildCityMeshes(parsed);

  let checkedRoadMeshes = 0;
  let checkedDashMeshes = 0;

  built.group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (!obj.name.startsWith('osm-roads-') && !obj.name.startsWith('osm-dashes-')) return;

    if (obj.name.startsWith('osm-roads-')) checkedRoadMeshes++;
    if (obj.name.startsWith('osm-dashes-')) checkedDashMeshes++;

    const pos = obj.geometry.attributes.position as THREE.BufferAttribute;
    assert.ok(pos.count > 0 && pos.count % 3 === 0, `${obj.name} should contain triangles`);

    for (let i = 0; i < pos.count; i += 3) {
      const ax = pos.getX(i);
      const az = pos.getZ(i);
      const bx = pos.getX(i + 1);
      const bz = pos.getZ(i + 1);
      const cx = pos.getX(i + 2);
      const cz = pos.getZ(i + 2);

      // Cross product Y component of (B - A) x (C - A)
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      assert.ok(
        crossY >= -1e-6,
        `Triangle ${i / 3} in ${obj.name} has downward winding crossY=${crossY}`,
      );
    }
  });

  assert.ok(checkedRoadMeshes >= 4, `Expected >= 4 merged road tier meshes, got ${checkedRoadMeshes}`);
  assert.ok(checkedDashMeshes >= 2, `Expected yellow + white dash meshes, got ${checkedDashMeshes}`);

  built.dispose();
});

test('sharp 90-degree and hairpin turns emit un-twisted segment quads plus coplanar CircleGeometry disc joints', () => {
  const roadWidth = 14;
  const roadY = 0.12;
  const built = buildCityMeshes({
    origin: { lat: 31.2397, lon: 121.4998 },
    roads: [
      {
        id: 9001,
        name: '急彎測試路',
        highway: 'primary',
        tier: 'primary',
        width: roadWidth,
        y: roadY,
        points: [
          { x: 0, z: 0 },
          { x: 40, z: 0 },
          { x: 40, z: -40 },
          { x: 0, z: -38 }, // sharp hairpin turn
        ],
        oneway: false,
      },
    ],
    roadSegments: [],
    buildings: [],
    waters: [],
    spawn: { x: 0, z: 0, heading: 0, roadName: '急彎測試路', tierLabelZh: '主幹道' },
    stats: { roadCount: 1, buildingCount: 0, waterCount: 0, namedRoadCount: 1 },
  });

  const roadMesh = built.group.getObjectByName('osm-roads-primary') as THREE.Mesh | undefined;
  const dashMesh = built.group.getObjectByName('osm-dashes-yellow') as THREE.Mesh | undefined;
  assert.ok(roadMesh, 'Expected osm-roads-primary mesh');
  assert.ok(dashMesh, 'Expected osm-dashes-yellow mesh');

  // 3 segments * 2 triangles = 6 quad triangles; 4 nodes * 14 disc triangles = 56 joint triangles
  const pos = roadMesh.geometry.attributes.position as THREE.BufferAttribute;
  const norm = roadMesh.geometry.attributes.normal as THREE.BufferAttribute;
  const expectedTris = 3 * 2 + 4 * 14;
  assert.equal(pos.count / 3, expectedTris);

  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getY(i) - roadY) < 1e-6, 'All road quad & circle joint vertices share exact y');
    assert.ok(norm.getY(i) > 0.99, 'All road quad & circle joint normals face upward (+Y)');
  }

  // Every triangle in road mesh and dash mesh must be front-facing upward
  for (const mesh of [roadMesh, dashMesh]) {
    const p = mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i);
      const az = p.getZ(i);
      const bx = p.getX(i + 1);
      const bz = p.getZ(i + 1);
      const cx = p.getX(i + 2);
      const cz = p.getZ(i + 2);
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      assert.ok(crossY >= -1e-6, `Downward winding in ${mesh.name}: crossY=${crossY}`);
    }
  }

  // Check corner joint coverage: vertex at outer diagonal of (40, 0) reaches radius = roadWidth / 2
  let maxDistFromCorner = 0;
  for (let i = 0; i < pos.count; i++) {
    const d = Math.hypot(pos.getX(i) - 40, pos.getZ(i) - 0);
    if (d <= roadWidth * 0.55 && d > maxDistFromCorner) {
      maxDistFromCorner = d;
    }
  }
  assert.ok(
    Math.abs(maxDistFromCorner - roadWidth * 0.5) < 0.05,
    `Expected circular joint radius ${roadWidth * 0.5}, got max ${maxDistFromCorner}`,
  );

  // Dash triangles must stay strictly inside road bounds (no corner stretching)
  const dp = dashMesh.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dp.count; i++) {
    assert.ok(dp.getX(i) >= -1 && dp.getX(i) <= 41);
    assert.ok(dp.getZ(i) >= -41 && dp.getZ(i) <= 1);
  }

  built.dispose();
});
