import * as THREE from 'three';
import { getChunkRecord } from '../core/chunkDb';
import {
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

/**
 * Dynamic 3D Chunk Streaming Manager:
 * - LOAD_RADIUS = 2 (5x5 = ~2km x 2km visible around the vehicle)
 * - UNLOAD_RADIUS = 3 (hysteresis band to prevent boundary thrashing)
 * - Fetches asynchronously from IndexedDB, sorted nearest-first
 * - Builds at most 1 chunk mesh per frame to keep driving silky smooth at 60 FPS
 * - Disposes removed chunk geometries immediately and deletes Map references
 */
export class ChunkManager {
  readonly loadedChunks = new Map<string, THREE.Group>();

  private readonly parentGroup: THREE.Group;
  private readonly builtDisposers = new Map<string, () => void>();
  private readonly chunkRoadSegments = new Map<string, RoadSegment[]>();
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
    this.emptyKeys.clear();
    this.inFlightFetches.clear();
    this.readyToBuildQueue.length = 0;
  }

  /**
   * Call once per animation frame with the vehicle's current world (x, z).
   * Unloads chunks beyond UNLOAD_RADIUS, queues missing chunks within LOAD_RADIUS
   * nearest-first, and builds at most 1 chunk geometry per frame.
   */
  update(carX: number, carZ: number): void {
    if (!this.source) return;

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
      }
    }

    // Also prune stale emptyKeys / readyQueue entries far from player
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
        this.parentGroup.add(built.group);
        this.loadedChunks.set(nextChunk.key, built.group);
        this.builtDisposers.set(nextChunk.key, built.dispose);
        this.chunkRoadSegments.set(nextChunk.key, extractRoadSegmentsFromChunk(nextChunk));
      }
    }
  }

  /**
   * O(1) road-segment lookup restricted to the vehicle's current chunk and 8 adjacent chunks.
   */
  getNearbyRoadSegments(x: number, z: number): RoadSegment[] {
    const center = worldToChunkCoord(x, z);
    const out: RoadSegment[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const key = `${center.cx + dx},${center.cz + dz}`;
        const segs = this.chunkRoadSegments.get(key);
        if (segs && segs.length > 0) {
          out.push(...segs);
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
