import * as THREE from 'three';

const MAX_PARTICLES = 180;

/**
 * Zero-GC ring-buffer tire smoke emitter for Taipei Rush handbrake drifts.
 * Positions are stored in floating-origin render space and shifted on rebase.
 */
export class DriftSmokeSystem {
  readonly points: THREE.Points;

  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly ages: Float32Array;
  private readonly lifetimes: Float32Array;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.PointsMaterial;
  private readonly tex: THREE.CanvasTexture;

  private cursor = 0;
  private emitAccum = 0;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.ages = new Float32Array(MAX_PARTICLES);
    this.lifetimes = new Float32Array(MAX_PARTICLES);

    // Park inactive particles far below ground
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -999;
      this.ages[i] = 999;
      this.lifetimes[i] = 0.7;
    }

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(235, 240, 246, 0.72)');
    grad.addColorStop(0.5, 'rgba(218, 226, 236, 0.35)');
    grad.addColorStop(1, 'rgba(218, 226, 236, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);

    this.tex = new THREE.CanvasTexture(canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;

    this.mat = new THREE.PointsMaterial({
      map: this.tex,
      size: 2.35,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.name = 'drift-smoke-particles';
    scene.add(this.points);
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const i3 = i * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
    this.velocities[i3] = vx;
    this.velocities[i3 + 1] = vy;
    this.velocities[i3 + 2] = vz;
    this.ages[i] = 0;
    this.lifetimes[i] = 0.55 + (i % 5) * 0.08;
  }

  shiftOrigin(deltaX: number, deltaZ: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.ages[i] < this.lifetimes[i]) {
        const i3 = i * 3;
        this.positions[i3] -= deltaX;
        this.positions[i3 + 2] -= deltaZ;
      }
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -999;
      this.ages[i] = 999;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  update(
    dt: number,
    emitActive: boolean,
    renderX: number,
    renderZ: number,
    heading: number,
    carVx: number,
    carVz: number,
  ): void {
    let dirty = false;

    if (emitActive) {
      this.emitAccum += dt;
      const interval = 0.032;
      if (this.emitAccum >= interval) {
        this.emitAccum = 0;
        const sinH = Math.sin(heading);
        const cosH = Math.cos(heading);
        const rx = cosH;
        const rz = -sinH;
        const rearX = renderX - sinH * 1.45;
        const rearZ = renderZ - cosH * 1.45;
        const spread = 0.96;

        // Left & right rear tires
        this.spawn(
          rearX - rx * spread + (Math.random() - 0.5) * 0.25,
          0.32,
          rearZ - rz * spread + (Math.random() - 0.5) * 0.25,
          -carVx * 0.08 + (Math.random() - 0.5) * 1.4,
          1.25 + Math.random() * 0.9,
          -carVz * 0.08 + (Math.random() - 0.5) * 1.4,
        );
        this.spawn(
          rearX + rx * spread + (Math.random() - 0.5) * 0.25,
          0.32,
          rearZ + rz * spread + (Math.random() - 0.5) * 0.25,
          -carVx * 0.08 + (Math.random() - 0.5) * 1.4,
          1.25 + Math.random() * 0.9,
          -carVz * 0.08 + (Math.random() - 0.5) * 1.4,
        );
        dirty = true;
      }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.ages[i] >= this.lifetimes[i]) continue;
      this.ages[i] += dt;
      const i3 = i * 3;
      if (this.ages[i] >= this.lifetimes[i]) {
        this.positions[i3 + 1] = -999;
      } else {
        this.positions[i3] += this.velocities[i3] * dt;
        this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
        this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
        this.velocities[i3] *= 0.95;
        this.velocities[i3 + 2] *= 0.95;
      }
      dirty = true;
    }

    if (dirty) {
      (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  dispose(): void {
    this.points.parent?.remove(this.points);
    this.geo.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
