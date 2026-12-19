import * as THREE from 'three';

export interface TestVehicleRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  updateVisuals: (
    steerAngle: number,
    wheelSpin: number,
    braking: boolean,
    pitch?: number,
    roll?: number,
    drifting?: boolean,
  ) => void;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  grad.addColorStop(0.6, 'rgba(15, 23, 42, 0.25)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHeadlightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(64, 256, 64, 0);
  grad.addColorStop(0, 'rgba(255, 244, 196, 0.52)');
  grad.addColorStop(0.5, 'rgba(255, 244, 196, 0.18)');
  grad.addColorStop(1, 'rgba(255, 244, 196, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(46, 256);
  ctx.lineTo(82, 256);
  ctx.lineTo(124, 0);
  ctx.lineTo(4, 0);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a composite procedural 3D test vehicle with suspension `bodyPivot`
 * for expressive acceleration squat, braking dive, cornering roll, and glowing taillights.
 * Forward direction is +Z so car.rotation.y = heading aligns with (sin(h), 0, cos(h)).
 */
export function createTestVehicle(): TestVehicleRig {
  const group = new THREE.Group();
  group.name = 'test-vehicle';

  // Suspension pivot keeps wheels planted while the upper chassis pitches & rolls dynamically
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'vehicle-body-pivot';
  bodyPivot.position.set(0, 0.36, 0);
  group.add(bodyPivot);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xd9532f,
    roughness: 0.36,
    metalness: 0.18,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x262d38,
    roughness: 0.78,
    metalness: 0.1,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1b2638,
    roughness: 0.12,
    metalness: 0.35,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1e2228,
    roughness: 0.92,
    metalness: 0.04,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ec,
    roughness: 0.28,
    metalness: 0.72,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xffe49e,
    emissiveIntensity: 2.2,
    roughness: 0.1,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });
  mats.push(bodyMat, trimMat, glassMat, tireMat, rimMat, headlightMat, taillightMat);

  // Offsets inside bodyPivot subtract 0.36 from original ground-based Y positions
  const yOff = -0.36;

  // 1. Lower skirt / bumper deck
  const skirtGeo = new THREE.BoxGeometry(2.02, 0.26, 4.46);
  const skirt = new THREE.Mesh(skirtGeo, trimMat);
  skirt.position.set(0, 0.44 + yOff, 0);
  skirt.castShadow = true;
  bodyPivot.add(skirt);
  geos.push(skirtGeo);

  // 2. Main sculpted chassis hull
  const bodyGeo = new THREE.BoxGeometry(1.96, 0.56, 4.32);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.set(0, 0.78 + yOff, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  bodyPivot.add(body);
  geos.push(bodyGeo);

  // 3. Cabin greenhouse (glass)
  const cabinGeo = new THREE.BoxGeometry(1.68, 0.54, 2.24);
  const cabin = new THREE.Mesh(cabinGeo, glassMat);
  cabin.position.set(0, 1.28 + yOff, -0.22);
  cabin.castShadow = true;
  bodyPivot.add(cabin);
  geos.push(cabinGeo);

  // 4. Roof panel cap
  const roofGeo = new THREE.BoxGeometry(1.62, 0.08, 1.98);
  const roof = new THREE.Mesh(roofGeo, bodyMat);
  roof.position.set(0, 1.56 + yOff, -0.24);
  bodyPivot.add(roof);
  geos.push(roofGeo);

  // 5. Roof LiDAR / test survey beacon puck
  const lidarGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.16, 16);
  const lidar = new THREE.Mesh(lidarGeo, trimMat);
  lidar.position.set(0, 1.67 + yOff, -0.18);
  bodyPivot.add(lidar);
  geos.push(lidarGeo);

  // 6. Front grille
  const grilleGeo = new THREE.BoxGeometry(1.24, 0.24, 0.08);
  const grille = new THREE.Mesh(grilleGeo, trimMat);
  grille.position.set(0, 0.68 + yOff, 2.18);
  bodyPivot.add(grille);
  geos.push(grilleGeo);

  // 7. Headlights (+Z front)
  const headGeo = new THREE.BoxGeometry(0.42, 0.16, 0.1);
  const headL = new THREE.Mesh(headGeo, headlightMat);
  headL.position.set(-0.68, 0.78 + yOff, 2.18);
  const headR = new THREE.Mesh(headGeo, headlightMat);
  headR.position.set(0.68, 0.78 + yOff, 2.18);
  bodyPivot.add(headL, headR);
  geos.push(headGeo);

  // Forward directional headlight beam projection on the asphalt
  const beamTex = createHeadlightBeamTexture();
  texs.push(beamTex);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.75,
  });
  mats.push(beamMat);
  const beamGeo = new THREE.PlaneGeometry(3.2, 7.2);
  beamGeo.rotateX(-Math.PI / 2);
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.position.set(0, 0.05, 5.7);
  group.add(beamMesh);
  geos.push(beamGeo);

  // 8. Rear taillights (-Z back, glow sharply on brake & handbrake drift)
  const tailGeo = new THREE.BoxGeometry(0.5, 0.15, 0.08);
  const tailL = new THREE.Mesh(tailGeo, taillightMat);
  tailL.position.set(-0.66, 0.8 + yOff, -2.18);
  const tailR = new THREE.Mesh(tailGeo, taillightMat);
  tailR.position.set(0.66, 0.8 + yOff, -2.18);
  bodyPivot.add(tailL, tailR);
  geos.push(tailGeo);

  // 9. Four wheels (front pair inside steering pivots)
  const tireGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.28, 12);
  hubGeo.rotateZ(Math.PI / 2);
  geos.push(tireGeo, hubGeo);

  const wheelMeshes: THREE.Group[] = [];
  const frontPivots: THREE.Group[] = [];

  const wheelCoords: Array<{ x: number; z: number; front: boolean }> = [
    { x: -0.98, z: 1.38, front: true },
    { x: 0.98, z: 1.38, front: true },
    { x: -0.98, z: -1.36, front: false },
    { x: 0.98, z: -1.36, front: false },
  ];

  for (const wc of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wc.x, 0.36, wc.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    tire.castShadow = true;
    spinGroup.add(tire, hub);
    pivot.add(spinGroup);
    group.add(pivot);

    wheelMeshes.push(spinGroup);
    if (wc.front) frontPivots.push(pivot);
  }

  // 10. Ground contact shadow disc
  const shadowTex = createContactShadowTexture();
  texs.push(shadowTex);
  const shadowGeo = new THREE.PlaneGeometry(3.2, 5.6);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.set(0, 0.03, 0);
  group.add(shadowMesh);
  geos.push(shadowGeo);
  mats.push(shadowMat);

  return {
    group,
    bodyPivot,
    updateVisuals: (
      steerAngle: number,
      wheelSpin: number,
      braking: boolean,
      pitch = 0,
      roll = 0,
      drifting = false,
    ) => {
      for (const pivot of frontPivots) {
        pivot.rotation.y = steerAngle;
      }
      for (const wheel of wheelMeshes) {
        wheel.rotation.x = wheelSpin;
      }
      bodyPivot.rotation.x = pitch;
      bodyPivot.rotation.z = roll;
      taillightMat.emissiveIntensity = drifting ? 3.8 : braking ? 3.1 : 0.85;
    },
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
