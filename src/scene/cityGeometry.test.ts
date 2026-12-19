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
