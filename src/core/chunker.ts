import { CHUNK_SIZE, IGNORED_HIGHWAY_TYPES, type ChunkCoord, type ChunkData } from './chunkTypes';
import type { ParsedBuilding, ParsedCityData, ParsedRoad, ParsedWater, Point2D } from './types';

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function parseChunkKey(key: string): ChunkCoord {
  const comma = key.indexOf(',');
  const cx = parseInt(key.slice(0, comma), 10) || 0;
  const cz = parseInt(key.slice(comma + 1), 10) || 0;
  return { cx, cz, key };
}

export function worldToChunkCoord(x: number, z: number, size = CHUNK_SIZE): ChunkCoord {
  const cx = Math.floor(x / size);
  const cz = Math.floor(z / size);
  return { cx, cz, key: chunkKey(cx, cz) };
}

export function isIgnoredHighway(highway?: string): boolean {
  if (!highway) return true;
  return IGNORED_HIGHWAY_TYPES.has(highway.trim().toLowerCase());
}

/**
 * Returns every 400m chunk key touched by a polyline segment using simple grid stepping
 * so long roads spanning multiple chunks never vanish when crossing a chunk border.
 */
export function getSegmentChunkKeys(a: Point2D, b: Point2D, size = CHUNK_SIZE): string[] {
  const ca = worldToChunkCoord(a.x, a.z, size);
  const cb = worldToChunkCoord(b.x, b.z, size);
  if (ca.key === cb.key) return [ca.key];

  const keys = new Set<string>();
  keys.add(ca.key);
  keys.add(cb.key);

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dist = Math.hypot(dx, dz);
  // Sample along the segment every half-chunk so diagonal crossings never miss intermediate cells
  const steps = Math.max(1, Math.min(200, Math.ceil(dist / (size * 0.45))));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const c = worldToChunkCoord(a.x + dx * t, a.z + dz * t, size);
    keys.add(c.key);
  }
  return Array.from(keys);
}

/**
 * Groups a ParsedRoad's segments into every 400m chunk it crosses.
 * Each chunk receives minimal contiguous sub-polylines for its own segments.
 */
export function splitRoadAcrossChunks(
  road: ParsedRoad,
  size = CHUNK_SIZE,
): Array<{ key: string; cx: number; cz: number; road: ParsedRoad }> {
  const pts = road.points;
  if (pts.length < 2) return [];

  const buckets = new Map<string, Point2D[][]>();

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const keys = getSegmentChunkKeys(a, b, size);
    for (const key of keys) {
      let chains = buckets.get(key);
      if (!chains) {
        chains = [];
        buckets.set(key, chains);
      }
      const lastChain = chains[chains.length - 1];
      if (
        lastChain &&
        Math.abs(lastChain[lastChain.length - 1].x - a.x) < 1e-4 &&
        Math.abs(lastChain[lastChain.length - 1].z - a.z) < 1e-4
      ) {
        lastChain.push(b);
      } else {
        chains.push([a, b]);
      }
    }
  }

  const out: Array<{ key: string; cx: number; cz: number; road: ParsedRoad }> = [];
  for (const [key, chains] of buckets.entries()) {
    const { cx, cz } = parseChunkKey(key);
    for (const chain of chains) {
      out.push({
        key,
        cx,
        cz,
        road: {
          ...road,
          points: chain,
        },
      });
    }
  }
  return out;
}

export function computePointsCentroid(points: readonly Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, z: 0 };
  let sx = 0;
  let sz = 0;
  for (const p of points) {
    sx += p.x;
    sz += p.z;
  }
  return { x: sx / points.length, z: sz / points.length };
}

export function getBuildingChunkCoord(building: ParsedBuilding, size = CHUNK_SIZE): ChunkCoord {
  const c = computePointsCentroid(building.footprint);
  return worldToChunkCoord(c.x, c.z, size);
}

export function getWaterChunkCoord(water: ParsedWater, size = CHUNK_SIZE): ChunkCoord {
  const c = computePointsCentroid(water.polygon);
  return worldToChunkCoord(c.x, c.z, size);
}

/**
 * Slices a complete in-memory ParsedCityData (from live Overpass API or built-in offline presets)
 * into a 400m spatial chunk Map so the exact same ChunkManager renders every city uniformly.
 */
export function sliceParsedCityIntoChunks(
  cityData: ParsedCityData,
  size = CHUNK_SIZE,
): Map<string, ChunkData> {
  const map = new Map<string, ChunkData>();
  const ensure = (key: string, cx: number, cz: number): ChunkData => {
    let chunk = map.get(key);
    if (!chunk) {
      chunk = { key, cx, cz, roads: [], buildings: [], waters: [] };
      map.set(key, chunk);
    }
    return chunk;
  };

  for (const road of cityData.roads) {
    const pieces = splitRoadAcrossChunks(road, size);
    for (const p of pieces) {
      ensure(p.key, p.cx, p.cz).roads.push(p.road);
    }
  }

  for (const b of cityData.buildings) {
    const coord = getBuildingChunkCoord(b, size);
    ensure(coord.key, coord.cx, coord.cz).buildings.push(b);
  }

  for (const w of cityData.waters) {
    const coord = getWaterChunkCoord(w, size);
    ensure(coord.key, coord.cx, coord.cz).waters.push(w);
  }

  return map;
}

/**
 * Returns sorted chunk coordinates within Chebyshev radius around (centerCx, centerCz),
 * ordered strictly nearest-first for smooth async loading.
 */
export function getSortedChunkCoordsInRadius(
  centerCx: number,
  centerCz: number,
  radius: number,
): ChunkCoord[] {
  const list: Array<{ coord: ChunkCoord; distSq: number }> = [];
  for (let dz = -radius; dz <= radius; dz++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const cx = centerCx + dx;
      const cz = centerCz + dz;
      list.push({
        coord: { cx, cz, key: chunkKey(cx, cz) },
        distSq: dx * dx + dz * dz,
      });
    }
  }
  list.sort((a, b) => a.distSq - b.distSq);
  return list.map((item) => item.coord);
}
