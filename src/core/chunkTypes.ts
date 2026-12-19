import type { LatLon, ParsedBuilding, ParsedRoad, ParsedWater, RoadSegment, SpawnPose } from './types';

export const CHUNK_SIZE = 400; // 400m x 400m spatial grid cell
export const LOAD_RADIUS = 2; // 5x5 grid = ~2km x 2km visible around the car
export const UNLOAD_RADIUS = 3; // Hysteresis band (strictly larger than LOAD_RADIUS)
export const BATCH_FLUSH_FEATURES = 500;
export const BATCH_FLUSH_MS = 10_000;
export const NODE_FLUSH_BATCH = 20_000;

export const IGNORED_HIGHWAY_TYPES = new Set([
  'footway',
  'steps',
  'path',
  'cycleway',
  'bridleway',
  'pedestrian',
  'corridor',
]);

export type StreamImportFormat = 'geojsonl' | 'geojson' | 'overpass';

export interface ChunkCoord {
  cx: number;
  cz: number;
  key: string;
}

export interface ChunkData {
  key: string;
  cx: number;
  cz: number;
  roads: ParsedRoad[];
  buildings: ParsedBuilding[];
  waters: ParsedWater[];
}

export interface ChunkRecord extends ChunkData {
  pk: string; // `${cityId}|${cx},${cz}`
  cityId: string;
}

export interface CachedCityMeta {
  id: string;
  name: string;
  subtitle: string;
  origin: LatLon;
  spawn: SpawnPose;
  format: StreamImportFormat;
  fileSizeBytes: number;
  roadCount: number;
  buildingCount: number;
  waterCount: number;
  namedRoadCount: number;
  chunkCount: number;
  createdAt: number;
  warning?: string;
}

export interface ImportProgressSnapshot {
  phase: 'detecting' | 'parsing' | 'flushing' | 'finalizing' | 'done' | 'error' | 'cancelled';
  format?: StreamImportFormat;
  bytesRead: number;
  totalBytes: number;
  roadCount: number;
  buildingCount: number;
  waterCount: number;
  chunkCount: number;
  nodeCount: number;
  message: string;
  warning?: string;
  error?: string;
}

export type ImportWorkerRequest = {
  type: 'start';
  cityId: string;
  cityName: string;
  file: File;
  explicitOrigin?: LatLon;
};

export type ImportWorkerMessage =
  | { type: 'progress'; snapshot: ImportProgressSnapshot }
  | { type: 'complete'; meta: CachedCityMeta }
  | { type: 'error'; message: string };

export function extractRoadSegmentsFromChunk(chunk: ChunkData): RoadSegment[] {
  const segments: RoadSegment[] = [];
  for (const road of chunk.roads) {
    const pts = road.points;
    if (pts.length < 2) continue;
    const isMainRoad =
      road.tier === 'motorway' ||
      road.tier === 'primary' ||
      road.tier === 'secondary' ||
      road.tier === 'tertiary';
    const tierLabelZh =
      road.tier === 'motorway'
        ? '快速路 / 高速'
        : road.tier === 'primary'
          ? '主幹道'
          : road.tier === 'secondary'
            ? '次幹道'
            : road.tier === 'tertiary'
              ? '支幹道'
              : road.tier === 'residential'
                ? '住宅區道路'
                : '巷弄 / 聯絡道';

    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lengthSq = dx * dx + dz * dz;
      if (lengthSq < 0.04) continue;
      segments.push({
        roadId: road.id,
        name: road.name,
        tier: road.tier,
        tierLabelZh,
        width: road.width,
        isMainRoad,
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        dx,
        dz,
        lengthSq,
        length: Math.sqrt(lengthSq),
      });
    }
  }
  return segments;
}
