import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildChunkMeshGroup, createSharedChunkMaterials } from './chunkGeometry';

test('chunkGeometry builds single Float32Array meshes with 6-sided hex road joints and castShadow=false buildings', () => {
  const materials = createSharedChunkMaterials();
  const built = buildChunkMeshGroup(
    {
      key: '0,0',
      cx: 0,
      cz: 0,
      roads: [
        {
          id: 1,
          name: '串流大道',
          highway: 'primary',
          tier: 'primary',
          width: 14,
          y: 0.12,
          oneway: false,
          points: [
            { x: 0, z: 0 },
            { x: 60, z: 0 },
            { x: 60, z: 60 },
          ],
        },
      ],
      buildings: [
        {
          id: 10,
          name: '測試大樓',
          height: 36,
          areaSqm: 400,
          footprint: [
            { x: 15, z: 15 },
            { x: 35, z: 15 },
            { x: 35, z: 35 },
            { x: 15, z: 35 },
          ],
        },
      ],
      waters: [
        {
          id: 20,
          name: '河道',
          polygon: [
            { x: -40, z: -40 },
            { x: -10, z: -40 },
            { x: -10, z: -10 },
            { x: -40, z: -10 },
          ],
        },
      ],
    },
    materials,
  );

  const roads = built.group.getObjectByName('chunk-roads-0,0') as THREE.Mesh | undefined;
  const dashes = built.group.getObjectByName('chunk-dashes-0,0') as THREE.Mesh | undefined;
  const buildings = built.group.getObjectByName('chunk-buildings-0,0') as THREE.Mesh | undefined;
  const water = built.group.getObjectByName('chunk-water-0,0') as THREE.Mesh | undefined;

  assert.ok(roads && dashes && buildings && water);
  assert.equal(buildings.castShadow, false, 'Large streamed chunk buildings must disable castShadow');

  // Roads: 2 segment quads (4 tris) + 3 vertices * 6 hex sides (18 tris) = 22 tris
  const rPos = roads.geometry.attributes.position as THREE.BufferAttribute;
  assert.ok(rPos.array instanceof Float32Array);
  assert.equal(rPos.count / 3, 22);

  // Verify upward +Y winding on road and dash meshes
  for (const m of [roads, dashes]) {
    const p = m.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i);
      const az = p.getZ(i);
      const bx = p.getX(i + 1);
      const bz = p.getZ(i + 1);
      const cx = p.getX(i + 2);
      const cz = p.getZ(i + 2);
      const crossY = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      assert.ok(crossY >= -1e-6, `Downward winding in ${m.name}: crossY=${crossY}`);
    }
  }

  // Floating origin: chunk 0,0 center is (200, 200)
  assert.equal(built.group.userData.chunkCenterX, 200);
  assert.equal(built.group.userData.chunkCenterZ, 200);

  // Building height spans [0, 36] with exact anti-mirrored local z in [15-200, 35-200] = [-185, -165]
  buildings.geometry.computeBoundingBox();
  const bb = buildings.geometry.boundingBox!;
  assert.ok(Math.abs(bb.min.y - 0) < 1e-4);
  assert.ok(Math.abs(bb.max.y - 36) < 1e-4);
  assert.ok(Math.abs(bb.min.z - (15 - 200)) < 1e-4);
  assert.ok(Math.abs(bb.max.z - (35 - 200)) < 1e-4);

  built.dispose();
  materials.dispose();
});

test('chunkGeometry keeps Float32Array vertices near zero even for chunks 800km from world origin', () => {
  const materials = createSharedChunkMaterials();
  const cx = 2000;
  const cz = -1500;
  const baseX = (cx + 0.5) * 400; // 800,200m
  const baseZ = (cz + 0.5) * 400; // -599,800m

  const built = buildChunkMeshGroup(
    {
      key: `${cx},${cz}`,
      cx,
      cz,
      roads: [
        {
          id: 99,
          name: '遠方高架',
          highway: 'motorway',
          tier: 'motorway',
          width: 18,
          y: 0.14, // older cached value; renderer should upgrade to ROAD_TIER_STYLES.motorway.y (0.215)
          oneway: false,
          points: [
            { x: baseX - 20, z: baseZ },
            { x: baseX + 20, z: baseZ },
          ],
        },
      ],
      buildings: [],
      waters: [],
    },
    materials,
  );

  assert.equal(built.group.userData.chunkCenterX, baseX);
  assert.equal(built.group.userData.chunkCenterZ, baseZ);

  const roads = built.group.getObjectByName(`chunk-roads-${cx},${cz}`) as THREE.Mesh;
  const pos = roads.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getX(i)) < 100, `Expected local X near 0, got ${pos.getX(i)}`);
    assert.ok(Math.abs(pos.getZ(i)) < 100, `Expected local Z near 0, got ${pos.getZ(i)}`);
    assert.ok(Math.abs(pos.getY(i) - 0.215) < 1e-4, `Expected upgraded motorway y=0.215, got ${pos.getY(i)}`);
  }

  built.dispose();
  materials.dispose();
});
