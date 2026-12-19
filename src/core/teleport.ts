import { projectLatLon } from './geo';
import type { GeoBounds, LatLon, RoadSegment, SpawnPose, TeleportHub } from './types';

export const TELEPORT_HUBS: readonly TeleportHub[] = [
  {
    id: 'tp-chongqing-jiefangbei',
    name: '重慶解放碑',
    subtitle: '渝中半島高密度立體路網',
    lat: 29.5572,
    lon: 106.577,
  },
  {
    id: 'tp-chengdu-chunxi',
    name: '成都春熙路',
    subtitle: '錦江核心商圈 · 太古里',
    lat: 30.6562,
    lon: 104.0815,
  },
  {
    id: 'tp-changsha-wuyi',
    name: '長沙五一廣場',
    subtitle: '湘江東岸核心商業十字路',
    lat: 28.23,
    lon: 112.94,
  },
  {
    id: 'tp-yichang-center',
    name: '宜昌市中心',
    subtitle: '西陵區長江濱江主幹道',
    lat: 30.7144,
    lon: 111.2847,
  },
];

/**
 * Attempts to parse geographic bounding box from standard OSM planet extract filenames, e.g.
 * `planet_102.366,27.272_113.134,33.178.osm` (minLon,minLat_maxLon,maxLat)
 * or swapped lat/lon ordering.
 */
export function parseGeoBoundsFromCityName(name: string): GeoBounds | null {
  const m = name.match(
    /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)_(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
  );
  if (!m) return null;

  const a1 = parseFloat(m[1]);
  const a2 = parseFloat(m[2]);
  const b1 = parseFloat(m[3]);
  const b2 = parseFloat(m[4]);
  if (![a1, a2, b1, b2].every(Number.isFinite)) return null;

  // Distinguish lon/lat vs lat/lon cleanly (in Mainland China & East Asia, lon > 60 and lat <= 60)
  const looksLonLat =
    Math.abs(a1) > Math.abs(a2) && Math.abs(a2) <= 85 && Math.abs(b2) <= 85;

  const minLon = looksLonLat ? Math.min(a1, b1) : Math.min(a2, b2);
  const maxLon = looksLonLat ? Math.max(a1, b1) : Math.max(a2, b2);
  const minLat = looksLonLat ? Math.min(a2, b2) : Math.min(a1, b1);
  const maxLat = looksLonLat ? Math.max(a2, b2) : Math.max(a1, b1);

  if (minLat >= maxLat || minLon >= maxLon) return null;
  if (minLat < -85 || maxLat > 85 || minLon < -180 || maxLon > 180) return null;

  return { minLat, maxLat, minLon, maxLon };
}

export function isLatLonWithinBounds(lat: number, lon: number, bounds: GeoBounds): boolean {
  return (
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lon >= bounds.minLon &&
    lon <= bounds.maxLon
  );
}

export function formatGeoBoundsZh(bounds: GeoBounds): string {
  return `緯度 ${bounds.minLat.toFixed(3)}°~${bounds.maxLat.toFixed(3)}°N · 經度 ${bounds.minLon.toFixed(3)}°~${bounds.maxLon.toFixed(3)}°E`;
}

/**
 * Converts a destination lat/lon to double-precision world (x, z) using the exact same
 * equirectangular projection used during chunk import.
 */
export function latLonToWorld(lat: number, lon: number, origin: LatLon): { x: number; z: number } {
  return projectLatLon(lat, lon, origin.lat, origin.lon);
}

function closestPointOnSegment(
  px: number,
  pz: number,
  seg: RoadSegment,
): { x: number; z: number; distSq: number } {
  let t = ((px - seg.ax) * seg.dx + (pz - seg.az) * seg.dz) / seg.lengthSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = seg.ax + seg.dx * t;
  const cz = seg.az + seg.dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return { x: cx, z: cz, distSq: ex * ex + ez * ez };
}

/**
 * Finds the best drivable main road nearest an arbitrary teleport target (tx, tz),
 * aligning spawn heading directly along the road's forward tangent vector.
 */
export function findNearestMainRoadSpawnAt(
  tx: number,
  tz: number,
  roadSegments: readonly RoadSegment[],
): SpawnPose | null {
  if (roadSegments.length === 0) return null;

  const mainNamed = roadSegments.filter((s) => s.isMainRoad && s.name && s.length >= 6);
  const mainAny = roadSegments.filter((s) => s.isMainRoad && s.length >= 4);
  const drivableAny = roadSegments.filter((s) => s.tier !== 'service');

  const pool =
    mainNamed.length > 0
      ? mainNamed
      : mainAny.length > 0
        ? mainAny
        : drivableAny.length > 0
          ? drivableAny
          : roadSegments;

  let bestSeg = pool[0];
  let bestPoint = closestPointOnSegment(tx, tz, bestSeg);
  let bestScore = Infinity;

  for (const seg of pool) {
    const pt = closestPointOnSegment(tx, tz, seg);
    const dist = Math.sqrt(pt.distSq);
    const tierBias =
      seg.tier === 'primary' || seg.tier === 'secondary'
        ? 0
        : seg.tier === 'tertiary'
          ? 8
          : seg.tier === 'motorway'
            ? 12
            : 25;
    const score = dist + tierBias;
    if (score < bestScore) {
      bestScore = score;
      bestSeg = seg;
      bestPoint = pt;
    }
  }

  return {
    x: bestPoint.x,
    z: bestPoint.z,
    heading: Math.atan2(bestSeg.dx, bestSeg.dz),
    roadName: bestSeg.name || '未命名道路',
    tierLabelZh: bestSeg.tierLabelZh,
  };
}
