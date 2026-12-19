import { ROAD_TIER_STYLES } from './cities';
import type {
  LatLon,
  NearestRoadInfo,
  OsmElement,
  OsmGeomPoint,
  OsmOverpassResponse,
  ParsedBuilding,
  ParsedCityData,
  ParsedRoad,
  ParsedWater,
  Point2D,
  RoadSegment,
  RoadTier,
  SpawnPose,
} from './types';

const METERS_PER_DEG_LAT = 110540;
const METERS_PER_DEG_LON_AT_EQUATOR = 111320;
const DEFAULT_FLOOR_HEIGHT_M = 3.2;

/**
 * Exact planar projection with (originLat, originLon) at world (0, 0).
 * +X = East, -Z = North (+Z = South).
 */
export function projectLatLon(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number,
): Point2D {
  const cosLat = Math.cos((originLat * Math.PI) / 180);
  return {
    x: (lon - originLon) * METERS_PER_DEG_LON_AT_EQUATOR * cosLat + 0,
    z: -(lat - originLat) * METERS_PER_DEG_LAT + 0,
  };
}

/**
 * Converts world (x, z) ground coordinates into Three.js 2D Shape (sx, sy)
 * coordinates so that after `geometry.rotateX(-Math.PI / 2)`:
 *   x' = sx = x
 *   y' = +sz (extrusion height goes strictly UP along +Y)
 *   z' = -sy = -(-z) = z (zero North-South mirror flip!)
 */
export function worldToShapePoint(x: number, z: number): { sx: number; sy: number } {
  return { sx: x, sy: -z };
}

export function classifyRoadTier(highway: string): RoadTier {
  const h = highway.toLowerCase();
  if (h === 'motorway' || h === 'motorway_link' || h === 'trunk' || h === 'trunk_link') {
    return 'motorway';
  }
  if (h === 'primary' || h === 'primary_link') {
    return 'primary';
  }
  if (h === 'secondary' || h === 'secondary_link') {
    return 'secondary';
  }
  if (h === 'tertiary' || h === 'tertiary_link') {
    return 'tertiary';
  }
  if (h === 'residential' || h === 'unclassified' || h === 'living_street' || h === 'road') {
    return 'residential';
  }
  return 'service';
}

export function computePolygonArea2D(points: readonly Point2D[]): number {
  if (points.length < 3) return 0;
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area2 += a.x * b.z - b.x * a.z;
  }
  return Math.abs(area2) * 0.5;
}

/**
 * Deterministic hash in [0, 1] from OSM element ID for reproducible fallback height variation.
 */
function deterministicUnitHash(id: number): number {
  const s = Math.sin(id * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export function parseMetersTag(raw?: string): number | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  const match = trimmed.match(/^([0-9]+(?:\.[0-9]+)?)/);
  if (!match) return null;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (trimmed.includes('ft') || trimmed.includes("'")) {
    return val * 0.3048;
  }
  return val;
}

/**
 * Resolves building extrusion height in meters:
 * 1) Explicit `building:levels` (* 3.2m) or `height` tag (prefers explicit `height` if both exist, or `building:levels * 3.2`)
 * 2) Otherwise maps footprint area into realistic 10m - 45m range.
 */
export function resolveBuildingHeight(
  tags: Record<string, string> | undefined,
  areaSqm: number,
  id: number,
): { height: number; levels?: number } {
  const parsedHeight = parseMetersTag(tags?.height);
  const rawLevels = tags?.['building:levels'] ? parseFloat(tags['building:levels']) : NaN;
  const validLevels = Number.isFinite(rawLevels) && rawLevels > 0 ? rawLevels : undefined;

  if (parsedHeight !== null) {
    return {
      height: Math.min(640, Math.max(3.5, parsedHeight)),
      levels: validLevels,
    };
  }

  if (validLevels !== undefined) {
    return {
      height: Math.min(640, Math.max(3.5, validLevels * DEFAULT_FLOOR_HEIGHT_M)),
      levels: validLevels,
    };
  }

  // Area-driven heuristic between 10m and 45m
  const normalizedArea = Math.min(1, Math.max(0, Math.log10(Math.max(areaSqm, 40) / 40) / 2.2));
  const jitter = (deterministicUnitHash(id) - 0.5) * 6;
  const rawFallback = 12 + normalizedArea * 30 + jitter;
  return {
    height: Math.min(45, Math.max(10, Math.round(rawFallback * 10) / 10)),
  };
}

function extractRoadName(tags?: Record<string, string>): string {
  if (!tags) return '';
  return (
    tags.name?.trim() ||
    tags['name:zh']?.trim() ||
    tags['name:zh-Hans']?.trim() ||
    tags['name:zh-Hant']?.trim() ||
    tags.ref?.trim() ||
    ''
  );
}

function deduplicateConsecutivePoints(points: Point2D[], minDistSq = 0.04): Point2D[] {
  if (points.length <= 1) return points;
  const out: Point2D[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dz = curr.z - prev.z;
    if (dx * dx + dz * dz >= minDistSq) {
      out.push(curr);
    }
  }
  return out;
}

export function buildOsmNodeMap(elements: readonly OsmElement[]): Map<number, OsmGeomPoint> {
  const nodeMap = new Map<number, OsmGeomPoint>();
  for (const el of elements) {
    if (
      el.type === 'node' &&
      typeof el.id === 'number' &&
      Number.isFinite(el.lat) &&
      Number.isFinite(el.lon)
    ) {
      nodeMap.set(el.id, { lat: el.lat!, lon: el.lon! });
    }
  }
  return nodeMap;
}

export function resolveWayGeometry(
  el: OsmElement,
  nodeMap: Map<number, OsmGeomPoint>,
): OsmGeomPoint[] | null {
  if (el.type !== 'way') return null;

  if (Array.isArray(el.geometry) && el.geometry.length >= 2) {
    const valid = el.geometry.filter(
      (pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon),
    );
    if (valid.length >= 2) return valid;
  }

  if (Array.isArray(el.nodes) && el.nodes.length >= 2) {
    const pts: OsmGeomPoint[] = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) pts.push(node);
    }
    if (pts.length >= 2) return pts;
  }

  return null;
}

/**
 * Computes the arithmetic mean center (average lat, average lon) of all valid coordinates
 * across both `out geom` inline ways and separated `node` + `way` Overpass responses.
 */
export function inferOriginFromOverpass(response: OsmOverpassResponse): LatLon | null {
  const elements = response.elements ?? [];
  const nodeMap = buildOsmNodeMap(elements);

  let sumLat = 0;
  let sumLon = 0;
  let count = 0;

  for (const el of elements) {
    if (el.type !== 'way') continue;
    const geom = resolveWayGeometry(el, nodeMap);
    if (!geom) continue;
    for (const pt of geom) {
      sumLat += pt.lat;
      sumLon += pt.lon;
      count++;
    }
  }

  if (count === 0) {
    for (const pt of nodeMap.values()) {
      sumLat += pt.lat;
      sumLon += pt.lon;
      count++;
    }
  }

  if (count === 0) return null;
  return {
    lat: sumLat / count,
    lon: sumLon / count,
  };
}

function propertiesToTags(props: unknown): Record<string, string> {
  const tags: Record<string, string> = {};
  if (!props || typeof props !== 'object') return tags;
  for (const [k, v] of Object.entries(props as Record<string, unknown>)) {
    if (typeof v === 'string') {
      tags[k] = v;
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      tags[k] = String(v);
    }
  }
  return tags;
}

function coordsRingToGeom(coords: unknown): OsmGeomPoint[] | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const pts: OsmGeomPoint[] = [];
  for (const item of coords) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const lon = Number(item[0]);
    const lat = Number(item[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      pts.push({ lat, lon });
    }
  }
  return pts.length >= 2 ? pts : null;
}

/**
 * Converts a GeoJSON FeatureCollection into the internal OsmOverpassResponse representation
 * so roads, buildings, and water bodies reuse the exact same projection and parsing pipeline.
 */
export function convertGeoJsonToOverpass(geojson: unknown): OsmOverpassResponse {
  if (!geojson || typeof geojson !== 'object') {
    throw new Error('無效的 GeoJSON 資料結構。');
  }
  const fc = geojson as { type?: string; features?: unknown[] };
  if (fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    throw new Error('GeoJSON 必須為包含 features 陣列的 FeatureCollection。');
  }

  const elements: OsmElement[] = [];
  let syntheticId = 1;

  for (const rawFeature of fc.features) {
    if (!rawFeature || typeof rawFeature !== 'object') continue;
    const feature = rawFeature as {
      id?: string | number;
      properties?: unknown;
      geometry?: { type?: string; coordinates?: unknown } | null;
    };
    const geom = feature.geometry;
    if (!geom || !geom.type || !geom.coordinates) continue;

    const tags = propertiesToTags(feature.properties);
    const numericId =
      typeof feature.id === 'number' && Number.isFinite(feature.id)
        ? feature.id
        : syntheticId++;

    const pushWay = (pts: OsmGeomPoint[] | null, idxSuffix = 0) => {
      if (!pts || pts.length < 2) return;
      elements.push({
        type: 'way',
        id: numericId * 100 + idxSuffix,
        tags,
        geometry: pts,
      });
    };

    if (geom.type === 'LineString') {
      pushWay(coordsRingToGeom(geom.coordinates));
    } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      geom.coordinates.forEach((line, idx) => pushWay(coordsRingToGeom(line), idx));
    } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
      // Use outer ring
      pushWay(coordsRingToGeom(geom.coordinates[0]));
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      geom.coordinates.forEach((poly, idx) => {
        if (Array.isArray(poly) && poly.length > 0) {
          pushWay(coordsRingToGeom(poly[0]), idx);
        }
      });
    }
  }

  return {
    version: 0.6,
    generator: 'GeoJSON FeatureCollection Converter',
    elements,
  };
}

function isWaterElement(tags?: Record<string, string>): boolean {
  if (!tags) return false;
  return (
    tags.natural === 'water' ||
    tags.waterway === 'riverbank' ||
    tags.waterway === 'dock' ||
    Boolean(tags.water)
  );
}

function isDrivableOrVisibleHighway(highway: string): boolean {
  const excluded = new Set([
    'proposed',
    'construction',
    'abandoned',
    'razed',
    'platform',
    'elevator',
    'corridor',
  ]);
  return !excluded.has(highway.toLowerCase());
}

export function parseOverpassData(
  response: OsmOverpassResponse,
  originLat: number,
  originLon: number,
): ParsedCityData {
  const roads: ParsedRoad[] = [];
  const buildings: ParsedBuilding[] = [];
  const waters: ParsedWater[] = [];
  const roadSegments: RoadSegment[] = [];
  const namedRoadSet = new Set<string>();

  const elements = response.elements ?? [];
  const nodeMap = buildOsmNodeMap(elements);

  for (const el of elements) {
    if (el.type !== 'way') continue;
    const tags = el.tags;
    if (!tags) continue;
    const geometry = resolveWayGeometry(el, nodeMap);
    if (!geometry || geometry.length < 2) continue;

    // 1. Buildings
    if (tags.building && tags.building !== 'no') {
      const projected = deduplicateConsecutivePoints(
        geometry.map((pt) => projectLatLon(pt.lat, pt.lon, originLat, originLon)),
      );
      // Remove duplicate closing vertex if present
      if (projected.length >= 4) {
        const first = projected[0];
        const last = projected[projected.length - 1];
        if ((first.x - last.x) ** 2 + (first.z - last.z) ** 2 < 0.25) {
          projected.pop();
        }
      }
      if (projected.length >= 3) {
        const areaSqm = computePolygonArea2D(projected);
        if (areaSqm >= 12) {
          const { height, levels } = resolveBuildingHeight(tags, areaSqm, el.id);
          buildings.push({
            id: el.id,
            name: tags.name?.trim() || '',
            footprint: projected,
            height,
            areaSqm,
            levels,
          });
        }
      }
      continue;
    }

    // 2. Water bodies
    if (isWaterElement(tags)) {
      const projected = deduplicateConsecutivePoints(
        geometry.map((pt) => projectLatLon(pt.lat, pt.lon, originLat, originLon)),
        0.25,
      );
      if (projected.length >= 4) {
        const first = projected[0];
        const last = projected[projected.length - 1];
        if ((first.x - last.x) ** 2 + (first.z - last.z) ** 2 < 1.0) {
          projected.pop();
        }
      }
      if (projected.length >= 3) {
        const areaSqm = computePolygonArea2D(projected);
        if (areaSqm >= 25) {
          waters.push({
            id: el.id,
            name: tags.name?.trim() || '',
            polygon: projected,
          });
        }
      }
      continue;
    }

    // 3. Roads
    if (tags.highway && isDrivableOrVisibleHighway(tags.highway)) {
      const tier = classifyRoadTier(tags.highway);
      const style = ROAD_TIER_STYLES[tier];
      const projected = deduplicateConsecutivePoints(
        geometry.map((pt) => projectLatLon(pt.lat, pt.lon, originLat, originLon)),
      );

      if (projected.length < 2) continue;

      const name = extractRoadName(tags);
      if (name) namedRoadSet.add(name);

      roads.push({
        id: el.id,
        name,
        highway: tags.highway,
        tier,
        width: style.width,
        y: style.y,
        points: projected,
        oneway: tags.oneway === 'yes' || tags.oneway === '1',
      });

      for (let i = 0; i < projected.length - 1; i++) {
        const a = projected[i];
        const b = projected[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lengthSq = dx * dx + dz * dz;
        if (lengthSq < 0.04) continue;
        roadSegments.push({
          roadId: el.id,
          name,
          tier,
          tierLabelZh: style.labelZh,
          width: style.width,
          isMainRoad: style.isMainRoad,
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
  }

  const spawn = findCenterMainRoadSpawn(roadSegments);

  return {
    origin: { lat: originLat, lon: originLon },
    roads,
    buildings,
    waters,
    roadSegments,
    spawn,
    stats: {
      roadCount: roads.length,
      buildingCount: buildings.length,
      waterCount: waters.length,
      namedRoadCount: namedRoadSet.size,
    },
  };
}

function closestPointOnSegment(
  px: number,
  pz: number,
  seg: RoadSegment,
): { x: number; z: number; distSq: number; t: number } {
  let t = ((px - seg.ax) * seg.dx + (pz - seg.az) * seg.dz) / seg.lengthSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = seg.ax + seg.dx * t;
  const cz = seg.az + seg.dz * t;
  const ex = px - cx;
  const ez = pz - cz;
  return { x: cx, z: cz, distSq: ex * ex + ez * ez, t };
}

/**
 * Finds the best spawn point on the main road closest to map origin (0, 0),
 * aligned along the road's forward tangent vector.
 */
export function findCenterMainRoadSpawn(roadSegments: readonly RoadSegment[]): SpawnPose {
  if (roadSegments.length === 0) {
    return {
      x: 0,
      z: 0,
      heading: 0,
      roadName: '未命名道路',
      tierLabelZh: '測試場地',
    };
  }

  // Prefer main drivable roads with a name & sufficient length near (0, 0)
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
  let bestPoint = closestPointOnSegment(0, 0, bestSeg);
  let bestScore = Infinity;

  for (const seg of pool) {
    const pt = closestPointOnSegment(0, 0, seg);
    const dist = Math.sqrt(pt.distSq);
    // Slight preference for primary/secondary roads over motorway ramps if nearly equidistant
    const tierBias =
      seg.tier === 'primary' || seg.tier === 'secondary'
        ? 0
        : seg.tier === 'tertiary'
          ? 6
          : seg.tier === 'motorway'
            ? 8
            : 18;
    const score = dist + tierBias;
    if (score < bestScore) {
      bestScore = score;
      bestSeg = seg;
      bestPoint = pt;
    }
  }

  const heading = Math.atan2(bestSeg.dx, bestSeg.dz);
  return {
    x: bestPoint.x,
    z: bestPoint.z,
    heading,
    roadName: bestSeg.name || '未命名道路',
    tierLabelZh: bestSeg.tierLabelZh,
  };
}

/**
 * Finds the real OSM road name currently under or closest to the test vehicle.
 */
export function findNearestRoad(
  x: number,
  z: number,
  roadSegments: readonly RoadSegment[],
): NearestRoadInfo {
  if (roadSegments.length === 0) {
    return {
      name: '無道路資料',
      tier: 'service',
      tierLabelZh: '未知',
      distance: 0,
    };
  }

  let bestNamedSeg: RoadSegment | null = null;
  let bestNamedDistSq = Infinity;

  let bestAnySeg: RoadSegment = roadSegments[0];
  let bestAnyDistSq = Infinity;

  for (const seg of roadSegments) {
    const pt = closestPointOnSegment(x, z, seg);
    if (pt.distSq < bestAnyDistSq) {
      bestAnyDistSq = pt.distSq;
      bestAnySeg = seg;
    }
    if (seg.name && pt.distSq < bestNamedDistSq) {
      bestNamedDistSq = pt.distSq;
      bestNamedSeg = seg;
    }
  }

  const anyDist = Math.sqrt(bestAnyDistSq);
  const namedDist = Math.sqrt(bestNamedDistSq);

  // If the nearest named road is within 24m (or within 14m of an unnamed link/footway), display the real named street
  if (bestNamedSeg && (namedDist <= 24 || namedDist - anyDist <= 14)) {
    return {
      name: bestNamedSeg.name,
      tier: bestNamedSeg.tier,
      tierLabelZh: bestNamedSeg.tierLabelZh,
      distance: Math.round(namedDist),
    };
  }

  return {
    name: bestAnySeg.name || `未命名${bestAnySeg.tierLabelZh}`,
    tier: bestAnySeg.tier,
    tierLabelZh: bestAnySeg.tierLabelZh,
    distance: Math.round(anyDist),
  };
}
