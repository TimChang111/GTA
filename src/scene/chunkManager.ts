import * as THREE from 'three';
import { getChunkRecord } from '../core/chunkDb';
import {
  CHUNK_SIZE,
  LOAD_RADIUS,
  UNLOAD_RADIUS,
  extractRoadSegmentsFromChunk,
  type ChunkData,
} from '../core/chunkTypes';
import {
  getSortedChunkCoordsInRadius,
  parseChunkKey,
  worldToChunkCoord,
} from '../core/chunker';
import { buildCollidersFromBuildings, type BuildingCollider } from '../core/collision';
import type { RoadSegment } from '../core/types';
import {
  buildChunkMeshGroup,
  createSharedChunkMaterials,
  type BuiltChunkGroup,
  type SharedChunkMaterials,
} from './chunkGeometry';

type ChunkSource =
  | { kind: 'idb'; cityId: string }
  | { kind: 'memory'; chunks: Map<string, ChunkData> };

export interface RenderOriginState {
  x: number;
  z: number;
}

export interface ChunkUpdateResult {
  shifted: boolean;
  deltaX: number; // amount subtracted from old render coords to get new render coords
  deltaZ: number;
  renderOrigin: RenderOriginState;
}

export const FLOATING_ORIGIN_THRESHOLD_M = 2000;

/**
 * Dynamic 3D Chunk Streaming Manager with Floating Origin:
 * - Logical coordinates (carX, carZ, roadSegments, buildingColliders) stay double-precision world (x, z)
 * - Every chunk mesh is built in double-precision local space relative to its chunkCenterX/Z
 * - group.position is positioned at (chunkCenter - renderOrigin)
 * - Whenever vehicle drifts > 2000m from renderOrigin (or teleports), rebases renderOrigin to current chunk center
 *   with zero IndexedDB reads/writes and zero far-from-origin Float32 jitter!
 */
export class ChunkManager {
  readonly loadedChunks = new Map<string, THREE.Group>();
  renderOrigin: RenderOriginState = { x: 0, z: 0 };

  private readonly parentGroup: THREE.Group;
  private readonly builtDisposers = new Map<string, () => void>();
  private readonly chunkRoadSegments = new Map<string, RoadSegment[]>();
  private readonly chunkBuildingColliders = new Map<string, BuildingCollider[]>();
  private readonly emptyKeys = new Set<string>();
  private readonly inFlightFetches = new Set<string>();
  private readonly readyToBuildQueue: ChunkData[] = [];
  private readonly materials: SharedChunkMaterials;

  private source: ChunkSource | null = null;
  private generation = 0;

  constructor(scene: THREE.Scene) {
    this.parentGroup = new THREE.Group();
    this.parentGroup.name = 'chunk-stream-root';
    scene.add(this.parentGroup);
    this.materials = createSharedChunkMaterials();
  }

  setIndexedDbCity(cityId: string): void {
    this.clearAllChunks();
    this.source = { kind: 'idb', cityId };
  }

  setMemoryChunks(chunks: Map<string, ChunkData>): void {
    this.clearAllChunks();
    this.source = { kind: 'memory', chunks };
  }

  clearAllChunks(): void {
    this.generation++;
    for (const [key, group] of this.loadedChunks.entries()) {
      this.parentGroup.remove(group);
      this.builtDisposers.get(key)?.();
    }
    this.loadedChunks.clear();
    this.builtDisposers.clear();
    this.chunkRoadSegments.clear();
    this.chunkBuildingColliders.clear();
    this.emptyKeys.clear();
    this.inFlightFetches.clear();
    this.readyToBuildQueue.length = 0;
  }

  /**
   * Explicitly rebases renderOrigin to the center of the chunk containing (worldX, worldZ)
   * and updates all loaded chunk group positions immediately.
   */
  resetRenderOrigin(worldX: number, worldZ: number): ChunkUpdateResult {
    const coord = worldToChunkCoord(worldX, worldZ);
    const nextX = (coord.cx + 0.5) * CHUNK_SIZE;
    const nextZ = (coord.cz + 0.5) * CHUNK_SIZE;
    const deltaX = nextX - this.renderOrigin.x;
    const deltaZ = nextZ - this.renderOrigin.z;
    this.renderOrigin = { x: nextX, z: nextZ };
    this.repositionLoadedChunks();
    return {
      shifted: deltaX !== 0 || deltaZ !== 0,
      deltaX,
      deltaZ,
      renderOrigin: this.renderOrigin,
    };
  }

  private repositionLoadedChunks(): void {
    for (const group of this.loadedChunks.values()) {
      const cx = (group.userData.chunkCenterX as number) ?? 0;
      const cz = (group.userData.chunkCenterZ as number) ?? 0;
      group.position.set(cx - this.renderOrigin.x, 0, cz - this.renderOrigin.z);
    }
  }

  /**
   * Converts double-precision world (wx, wz) into small floating-origin render space.
   */
  toRenderX(worldX: number): number {
    return worldX - this.renderOrigin.x;
  }

  toRenderZ(worldZ: number): number {
    return worldZ - this.renderOrigin.z;
  }

  /**
   * Call once per animation frame with double-precision world (carX, carZ).
   * - Checks floating origin threshold (> 2000m) and rebases smoothly if exceeded
   * - Unloads chunks beyond UNLOAD_RADIUS
   * - Queues missing chunks within LOAD_RADIUS nearest-first
   * - Builds at most 1 chunk geometry per frame
   */
  update(carX: number, carZ: number): ChunkUpdateResult {
    let shifted = false;
    let deltaX = 0;
    let deltaZ = 0;

    if (
      Math.hypot(carX - this.renderOrigin.x, carZ - this.renderOrigin.z) >
      FLOATING_ORIGIN_THRESHOLD_M
    ) {
      const res = this.resetRenderOrigin(carX, carZ);
      shifted = res.shifted;
      deltaX = res.deltaX;
      deltaZ = res.deltaZ;
    }

    if (!this.source) {
      return { shifted, deltaX, deltaZ, renderOrigin: this.renderOrigin };
    }

    const center = worldToChunkCoord(carX, carZ);

    // 1) Unload chunks strictly beyond UNLOAD_RADIUS (Chebyshev distance > 3)
    for (const [key, group] of this.loadedChunks.entries()) {
      const coord = parseChunkKey(key);
      const dist = Math.max(Math.abs(coord.cx - center.cx), Math.abs(coord.cz - center.cz));
      if (dist > UNLOAD_RADIUS) {
        this.parentGroup.remove(group);
        this.builtDisposers.get(key)?.();
        this.builtDisposers.delete(key);
        this.loadedChunks.delete(key);
        this.chunkRoadSegments.delete(key);
        this.chunkBuildingColliders.delete(key);
      }
    }

    // Prune stale emptyKeys / readyQueue entries far from player
    for (const key of this.emptyKeys) {
      const coord = parseChunkKey(key);
      if (Math.max(Math.abs(coord.cx - center.cx), Math.abs(coord.cz - center.cz)) > UNLOAD_RADIUS) {
        this.emptyKeys.delete(key);
      }
    }
    for (let i = this.readyToBuildQueue.length - 1; i >= 0; i--) {
      const c = this.readyToBuildQueue[i];
      if (Math.max(Math.abs(c.cx - center.cx), Math.abs(c.cz - center.cz)) > UNLOAD_RADIUS) {
        this.readyToBuildQueue.splice(i, 1);
      }
    }

    // 2) Queue missing chunks within LOAD_RADIUS ordered strictly nearest-first
    const desired = getSortedChunkCoordsInRadius(center.cx, center.cz, LOAD_RADIUS);
    for (const coord of desired) {
      const key = coord.key;
      if (
        this.loadedChunks.has(key) ||
        this.emptyKeys.has(key) ||
        this.inFlightFetches.has(key) ||
        this.readyToBuildQueue.some((item) => item.key === key)
      ) {
        continue;
      }

      if (this.source.kind === 'memory') {
        const memChunk = this.source.chunks.get(key);
        if (!memChunk) {
          this.emptyKeys.add(key);
        } else {
          this.readyToBuildQueue.push(memChunk);
        }
      } else {
        const activeGen = this.generation;
        const cityId = this.source.cityId;
        this.inFlightFetches.add(key);
        void getChunkRecord(cityId, key)
          .then((record) => {
            if (activeGen !== this.generation) return;
            this.inFlightFetches.delete(key);
            if (!record) {
              this.emptyKeys.add(key);
              return;
            }
            this.readyToBuildQueue.push(record);
          })
          .catch(() => {
            if (activeGen !== this.generation) return;
            this.inFlightFetches.delete(key);
            this.emptyKeys.add(key);
          });
      }
    }

    // 3) Sort build queue nearest-first and build AT MOST 1 chunk per frame
    if (this.readyToBuildQueue.length > 0) {
      this.readyToBuildQueue.sort((a, b) => {
        const da = (a.cx - center.cx) ** 2 + (a.cz - center.cz) ** 2;
        const db = (b.cx - center.cx) ** 2 + (b.cz - center.cz) ** 2;
        return da - db;
      });

      const nextChunk = this.readyToBuildQueue.shift()!;
      if (!this.loadedChunks.has(nextChunk.key)) {
        const built: BuiltChunkGroup = buildChunkMeshGroup(nextChunk, this.materials);
        const cx = (built.group.userData.chunkCenterX as number) ?? 0;
        const cz = (built.group.userData.chunkCenterZ as number) ?? 0;
        built.group.position.set(cx - this.renderOrigin.x, 0, cz - this.renderOrigin.z);
        this.parentGroup.add(built.group);
        this.loadedChunks.set(nextChunk.key, built.group);
        this.builtDisposers.set(nextChunk.key, built.dispose);
        this.chunkRoadSegments.set(nextChunk.key, extractRoadSegmentsFromChunk(nextChunk));
        this.chunkBuildingColliders.set(
          nextChunk.key,
          buildCollidersFromBuildings(nextChunk.buildings),
        );
      }
    }

    return { shifted, deltaX, deltaZ, renderOrigin: this.renderOrigin };
  }

  /**
   * Returns true once the given chunk and immediate neighbor fetches have settled
   * (either built into loadedChunks or marked empty).
   */
  hasPendingCenterLoads(x: number, z: number, radius = 1): boolean {
    const center = worldToChunkCoord(x, z);
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const key = `${center.cx + dx},${center.cz + dz}`;
        if (this.inFlightFetches.has(key)) return true;
        if (this.readyToBuildQueue.some((item) => item.key === key)) return true;
        if (!this.loadedChunks.has(key) && !this.emptyKeys.has(key)) return true;
      }
    }
    return false;
  }

  /**
   * O(1) road-segment lookup restricted to the vehicle's current chunk and adjacent chunks.
   */
  getNearbyRoadSegments(x: number, z: number, radius = 1): RoadSegment[] {
    const center = worldToChunkCoord(x, z);
    const out: RoadSegment[] = [];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const key = `${center.cx + dx},${center.cz + dz}`;
        const segs = this.chunkRoadSegments.get(key);
        if (segs && segs.length > 0) {
          out.push(...segs);
        }
      }
    }
    return out;
  }

  /**
   * Lightweight building collider lookup strictly limited to buildings within `rangeM` (default 30m)
   * across at most the vehicle's current chunk and adjacent neighbor chunks.
   */
  getNearbyBuildingColliders(x: number, z: number, rangeM = 30): BuildingCollider[] {
    const center = worldToChunkCoord(x, z);
    const out: BuildingCollider[] = [];
    const minQx = x - rangeM;
    const maxQx = x + rangeM;
    const minQz = z - rangeM;
    const maxQz = z + rangeM;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = `${center.cx + dx},${center.cz + dz}`;
        const list = this.chunkBuildingColliders.get(key);
        if (!list || list.length === 0) continue;
        for (let i = 0; i < list.length; i++) {
          const c = list[i];
          if (c.maxX < minQx || c.minX > maxQx || c.maxZ < minQz || c.minZ > maxQz) {
            continue;
          }
          out.push(c);
        }
      }
    }
    return out;
  }

  getLoadedChunkCount(): number {
    return this.loadedChunks.size;
  }

  dispose(): void {
    this.clearAllChunks();
    this.materials.dispose();
    this.parentGroup.parent?.remove(this.parentGroup);
  }
}
