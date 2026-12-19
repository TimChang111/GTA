/// <reference lib="webworker" />

import {
  appendChunkBatch,
  clearTempNodes,
  deleteCachedCity,
  getTempNodesByIds,
  putTempNodesBatch,
  saveCityMeta,
} from '../core/chunkDb';
import {
  BATCH_FLUSH_FEATURES,
  BATCH_FLUSH_MS,
  NODE_FLUSH_BATCH,
  type CachedCityMeta,
  type ChunkData,
  type ImportWorkerMessage,
  type ImportWorkerRequest,
  type StreamImportFormat,
} from '../core/chunkTypes';
import {
  getBuildingChunkCoord,
  getWaterChunkCoord,
  isIgnoredHighway,
  splitRoadAcrossChunks,
} from '../core/chunker';
import { ROAD_TIER_STYLES } from '../core/cities';
import {
  classifyRoadTier,
  computePolygonArea2D,
  projectLatLon,
  resolveBuildingHeight,
} from '../core/geo';
import {
  StreamingArrayObjectExtractor,
  StreamingLineSplitter,
  detectStreamFormat,
} from '../core/streamParser';
import type {
  LatLon,
  OsmElement,
  OsmGeomPoint,
  ParsedBuilding,
  ParsedRoad,
  ParsedWater,
  Point2D,
  SpawnPose,
} from '../core/types';

declare const self: DedicatedWorkerGlobalScope;

const SEPARATED_OVERPASS_WARNING =
  '偵測到 node 與 way 分離的 Overpass JSON，已啟用 IndexedDB 暫存節點；建議轉為 .geojsonl 可獲得最穩定的超大檔速度。';

function postMsg(msg: ImportWorkerMessage): void {
  self.postMessage(msg);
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

function extractRoadName(tags: Record<string, string>): string {
  return (
    tags.name?.trim() ||
    tags['name:zh']?.trim() ||
    tags['name:zh-Hans']?.trim() ||
    tags['name:zh-Hant']?.trim() ||
    tags.ref?.trim() ||
    ''
  );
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

function dedupePoints(points: Point2D[], minDistSq = 0.04): Point2D[] {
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

async function runStreamingImport(req: ImportWorkerRequest): Promise<void> {
  const { cityId, cityName, file, explicitOrigin } = req;
  const totalBytes = file.size || 0;

  let bytesRead = 0;
  let format: StreamImportFormat | undefined;
  let origin: LatLon | null = explicitOrigin ?? null;

  let roadCount = 0;
  let buildingCount = 0;
  let waterCount = 0;
  let nodeCount = 0;
  let namedRoadCount = 0;
  const namedRoadsSample = new Set<string>();
  const seenChunkKeys = new Set<string>();

  let warning: string | undefined;
  let warnedSeparatedNodes = false;

  // Bounded batch buffer flushed every 500 features or 10s then cleared for GC
  let chunkBuffer = new Map<string, ChunkData>();
  let bufferedFeatures = 0;
  let lastFlushAt = Date.now();
  let lastProgressAt = 0;
  let nextSyntheticId = 1;

  // Temporary separated Overpass node buffer (flushed every 20,000 nodes)
  const pendingNodes = new Map<number, OsmGeomPoint>();
  let usedTempNodes = false;

  // Track best spawn road near (0, 0) incrementally without keeping all roads in RAM
  let bestSpawnScore = Infinity;
  let spawnPose: SpawnPose = {
    x: 0,
    z: 0,
    heading: 0,
    roadName: '未命名道路',
    tierLabelZh: '主幹道',
  };

  const emitProgress = (
    phase: 'detecting' | 'parsing' | 'flushing' | 'finalizing',
    message: string,
    force = false,
  ) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < 120) return;
    lastProgressAt = now;
    postMsg({
      type: 'progress',
      snapshot: {
        phase,
        format,
        bytesRead,
        totalBytes,
        roadCount,
        buildingCount,
        waterCount,
        chunkCount: seenChunkKeys.size,
        nodeCount,
        message,
        warning,
      },
    });
  };

  const ensureChunkDelta = (key: string, cx: number, cz: number): ChunkData => {
    let delta = chunkBuffer.get(key);
    if (!delta) {
      delta = { key, cx, cz, roads: [], buildings: [], waters: [] };
      chunkBuffer.set(key, delta);
    }
    seenChunkKeys.add(key);
    return delta;
  };

  const flushChunkBuffer = async (force = false) => {
    if (bufferedFeatures === 0) return;
    if (!force && bufferedFeatures < BATCH_FLUSH_FEATURES && Date.now() - lastFlushAt < BATCH_FLUSH_MS) {
      return;
    }
    const batchToWrite = chunkBuffer;
    chunkBuffer = new Map<string, ChunkData>();
    bufferedFeatures = 0;
    lastFlushAt = Date.now();

    emitProgress('flushing', `正在寫入空間切片至 IndexedDB（已完成 ${seenChunkKeys.size} 個區塊）...`);
    await appendChunkBatch(cityId, batchToWrite);
    batchToWrite.clear();
  };

  const considerSpawnCandidate = (road: ParsedRoad) => {
    const style = ROAD_TIER_STYLES[road.tier];
    if (road.points.length < 2) return;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 16) continue;
      let t = (-a.x * dx - a.z * dz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cx = a.x + dx * t;
      const cz = a.z + dz * t;
      const dist = Math.hypot(cx, cz);

      const tierBias = style.isMainRoad
        ? road.tier === 'primary' || road.tier === 'secondary'
          ? 0
          : 8
        : 40;
      const nameBias = road.name ? 0 : 25;
      const score = dist + tierBias + nameBias;
      if (score < bestSpawnScore) {
        bestSpawnScore = score;
        spawnPose = {
          x: cx,
          z: cz,
          heading: Math.atan2(dx, dz),
          roadName: road.name || '未命名道路',
          tierLabelZh: style.labelZh,
        };
      }
    }
  };

  const lockOriginIfNeeded = (geom: readonly OsmGeomPoint[], isPriority: boolean): LatLon | null => {
    if (origin) return origin;
    if (!isPriority || geom.length === 0) return null;
    const first = geom[0];
    if (Number.isFinite(first.lat) && Number.isFinite(first.lon)) {
      origin = { lat: first.lat, lon: first.lon };
    }
    return origin;
  };

  const ingestGeometryWay = async (
    id: number,
    tags: Record<string, string>,
    geom: readonly OsmGeomPoint[],
    isClosedPolygon: boolean,
  ) => {
    if (geom.length < 2) return;

    const highway = tags.highway?.trim().toLowerCase();
    const hasBuilding = Boolean(tags.building && tags.building !== 'no');
    const isWater =
      tags.natural === 'water' || tags.waterway === 'riverbank' || tags.water === 'river';

    // Filter out non-drivable pedestrian/bike ways for clean high-FPS city streaming
    if (highway && isIgnoredHighway(highway) && !hasBuilding && !isWater) {
      return;
    }

    const isRoad = Boolean(highway && !hasBuilding && !isWater);
    if (!isRoad && !hasBuilding && !isWater) return;

    const refOrigin = lockOriginIfNeeded(geom, isRoad || hasBuilding);
    if (!refOrigin) return;

    const projected = dedupePoints(
      geom.map((pt) => projectLatLon(pt.lat, pt.lon, refOrigin.lat, refOrigin.lon)),
    );
    if (projected.length < 2) return;

    if (hasBuilding) {
      if (projected.length >= 2) {
        const first = projected[0];
        const last = projected[projected.length - 1];
        if (Math.hypot(first.x - last.x, first.z - last.z) < 0.25) {
          projected.pop();
        }
      }
      if (projected.length < 3) return;
      const areaSqm = computePolygonArea2D(projected);
      if (areaSqm < 8) return;
      const { height, levels } = resolveBuildingHeight(tags, areaSqm, id);
      const building: ParsedBuilding = {
        id,
        name: tags.name?.trim() || '',
        footprint: projected,
        height,
        areaSqm,
        levels,
      };
      const coord = getBuildingChunkCoord(building);
      ensureChunkDelta(coord.key, coord.cx, coord.cz).buildings.push(building);
      buildingCount++;
      bufferedFeatures++;
      await flushChunkBuffer();
      return;
    }

    if (isWater) {
      if (projected.length >= 2) {
        const first = projected[0];
        const last = projected[projected.length - 1];
        if (Math.hypot(first.x - last.x, first.z - last.z) < 0.25) {
          projected.pop();
        }
      }
      if (!isClosedPolygon && projected.length < 3) return;
      if (projected.length < 3) return;
      const areaSqm = computePolygonArea2D(projected);
      if (areaSqm < 25) return;
      const water: ParsedWater = {
        id,
        name: tags.name?.trim() || '',
        polygon: projected,
      };
      const coord = getWaterChunkCoord(water);
      ensureChunkDelta(coord.key, coord.cx, coord.cz).waters.push(water);
      waterCount++;
      bufferedFeatures++;
      await flushChunkBuffer();
      return;
    }

    if (isRoad && highway) {
      const tier = classifyRoadTier(highway);
      const style = ROAD_TIER_STYLES[tier];
      const name = extractRoadName(tags);
      if (name && namedRoadsSample.size < 2000 && !namedRoadsSample.has(name)) {
        namedRoadsSample.add(name);
        namedRoadCount++;
      }

      const road: ParsedRoad = {
        id,
        name,
        highway,
        tier,
        width: style.width,
        y: style.y,
        points: projected,
        oneway: tags.oneway === 'yes' || tags.oneway === '1',
      };

      considerSpawnCandidate(road);

      const pieces = splitRoadAcrossChunks(road);
      for (const piece of pieces) {
        ensureChunkDelta(piece.key, piece.cx, piece.cz).roads.push(piece.road);
      }
      roadCount++;
      bufferedFeatures++;
      await flushChunkBuffer();
    }
  };

  const processGeoJsonFeature = async (rawLineOrObj: string) => {
    let feature: {
      id?: number | string;
      type?: string;
      properties?: Record<string, unknown>;
      geometry?: { type?: string; coordinates?: unknown } | null;
    };
    try {
      feature = JSON.parse(rawLineOrObj);
    } catch {
      return;
    }
    if (!feature || !feature.geometry || !feature.geometry.coordinates) return;
    const tags = propertiesToTags(feature.properties);
    const id =
      typeof feature.id === 'number' && Number.isFinite(feature.id)
        ? feature.id
        : nextSyntheticId++;

    const gType = feature.geometry.type;
    const coords = feature.geometry.coordinates;

    if (gType === 'LineString') {
      const pts = coordsRingToGeom(coords);
      if (pts) await ingestGeometryWay(id, tags, pts, false);
    } else if (gType === 'MultiLineString' && Array.isArray(coords)) {
      for (const line of coords) {
        const pts = coordsRingToGeom(line);
        if (pts) await ingestGeometryWay(nextSyntheticId++, tags, pts, false);
      }
    } else if (gType === 'Polygon' && Array.isArray(coords) && coords.length > 0) {
      const outer = coordsRingToGeom(coords[0]);
      if (outer) await ingestGeometryWay(id, tags, outer, true);
    } else if (gType === 'MultiPolygon' && Array.isArray(coords)) {
      for (const poly of coords) {
        if (Array.isArray(poly) && poly.length > 0) {
          const outer = coordsRingToGeom(poly[0]);
          if (outer) await ingestGeometryWay(nextSyntheticId++, tags, outer, true);
        }
      }
    }
  };

  const processOverpassElement = async (rawObj: string) => {
    let el: OsmElement;
    try {
      el = JSON.parse(rawObj) as OsmElement;
    } catch {
      return;
    }
    if (!el || !el.type) return;

    if (el.type === 'node') {
      if (typeof el.id === 'number' && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
        if (!warnedSeparatedNodes) {
          warnedSeparatedNodes = true;
          warning = SEPARATED_OVERPASS_WARNING;
          emitProgress('parsing', SEPARATED_OVERPASS_WARNING, true);
        }
        pendingNodes.set(el.id, { lat: el.lat!, lon: el.lon! });
        nodeCount++;
        if (pendingNodes.size >= NODE_FLUSH_BATCH) {
          usedTempNodes = true;
          await putTempNodesBatch(pendingNodes);
          pendingNodes.clear();
          emitProgress('flushing', `已暫存 ${nodeCount.toLocaleString()} 個 OSM 節點至 IndexedDB...`, true);
        }
      }
      return;
    }

    if (el.type !== 'way') return;
    const tags = el.tags ?? {};
    const highway = tags.highway?.trim().toLowerCase();
    const hasBuilding = Boolean(tags.building && tags.building !== 'no');
    const isWater =
      tags.natural === 'water' || tags.waterway === 'riverbank' || tags.water === 'river';
    if (!hasBuilding && !isWater && (!highway || isIgnoredHighway(highway))) {
      return;
    }

    let geom: OsmGeomPoint[] | null = null;
    if (Array.isArray(el.geometry) && el.geometry.length >= 2) {
      geom = el.geometry.filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon));
    } else if (Array.isArray(el.nodes) && el.nodes.length >= 2) {
      if (!warnedSeparatedNodes) {
        warnedSeparatedNodes = true;
        warning = SEPARATED_OVERPASS_WARNING;
        emitProgress('parsing', SEPARATED_OVERPASS_WARNING, true);
      }
      const resolvedMap = usedTempNodes
        ? await getTempNodesByIds(el.nodes, pendingNodes)
        : pendingNodes;
      const pts: OsmGeomPoint[] = [];
      for (const nid of el.nodes) {
        const pt = resolvedMap.get(nid);
        if (pt) pts.push(pt);
      }
      geom = pts;
    }

    if (!geom || geom.length < 2) return;
    await ingestGeometryWay(el.id ?? nextSyntheticId++, tags, geom, hasBuilding || isWater);
  };

  // Clear any leftover temp nodes before starting a fresh import
  await clearTempNodes();
  emitProgress('detecting', '正在串流偵測檔案格式...', true);

  // Use raw ReadableStream reader for EXACT byte progress + streaming TextDecoder (never calls file.text())
  const stream = file.stream();
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');

  let headBuffer = '';
  let lineSplitter: StreamingLineSplitter | null = null;
  let arrayExtractor: StreamingArrayObjectExtractor | null = null;
  const pendingQueue: string[] = [];

  const drainQueue = async () => {
    if (pendingQueue.length === 0) return;
    const batch = pendingQueue.splice(0, pendingQueue.length);
    if (format === 'geojsonl' || format === 'geojson') {
      for (const item of batch) {
        await processGeoJsonFeature(item);
      }
    } else {
      for (const item of batch) {
        await processOverpassElement(item);
      }
    }
  };

  const feedTextChunk = async (text: string) => {
    if (!format) {
      headBuffer += text;
      // Wait for up to ~8KB or end of file to reliably detect format
      if (headBuffer.length < 4096) {
        return;
      }
      format = detectStreamFormat(file.name, headBuffer);
      if (format === 'geojsonl') {
        lineSplitter = new StreamingLineSplitter();
        lineSplitter.push(headBuffer, (line) => pendingQueue.push(line));
      } else {
        arrayExtractor = new StreamingArrayObjectExtractor(
          format === 'geojson' ? 'features' : 'elements',
        );
        arrayExtractor.push(headBuffer, (obj) => pendingQueue.push(obj));
      }
      headBuffer = '';
      emitProgress('parsing', `正在串流解析 ${format.toUpperCase()}...`, true);
      await drainQueue();
      return;
    }

    if (format === 'geojsonl' && lineSplitter) {
      lineSplitter.push(text, (line) => pendingQueue.push(line));
    } else if (arrayExtractor) {
      arrayExtractor.push(text, (obj) => pendingQueue.push(obj));
    }

    await drainQueue();
    emitProgress(
      'parsing',
      `正在串流切分 400m×400m 空間區塊（道路 ${roadCount.toLocaleString()} · 建築 ${buildingCount.toLocaleString()}）...`,
    );
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        bytesRead += value.byteLength;
        const decoded = decoder.decode(value, { stream: true });
        if (decoded) {
          await feedTextChunk(decoded);
        }
      }
    }

    const tail = decoder.decode();
    if (!format) {
      headBuffer += tail;
      format = detectStreamFormat(file.name, headBuffer);
      if (format === 'geojsonl') {
        const ls = new StreamingLineSplitter();
        lineSplitter = ls;
        ls.push(headBuffer, (line) => pendingQueue.push(line));
        ls.flush((line) => pendingQueue.push(line));
      } else {
        const ae = new StreamingArrayObjectExtractor(
          format === 'geojson' ? 'features' : 'elements',
        );
        arrayExtractor = ae;
        ae.push(headBuffer, (obj) => pendingQueue.push(obj));
      }
      headBuffer = '';
      await drainQueue();
    } else if (format === 'geojsonl') {
      const ls = lineSplitter as StreamingLineSplitter | null;
      if (ls) {
        if (tail) ls.push(tail, (line) => pendingQueue.push(line));
        ls.flush((line) => pendingQueue.push(line));
      }
      await drainQueue();
    } else if (tail) {
      const ae = arrayExtractor as StreamingArrayObjectExtractor | null;
      if (ae) ae.push(tail, (obj) => pendingQueue.push(obj));
      await drainQueue();
    }

    await flushChunkBuffer(true);
    pendingNodes.clear();
    await clearTempNodes();

    if (roadCount === 0 && buildingCount === 0) {
      await deleteCachedCity(cityId);
      throw new Error(
        '檔案中找不到可渲染的道路 (highway) 或建築 (building) 要素。請確認為有效的 GeoJSONSeq、GeoJSON 或 Overpass JSON。',
      );
    }

    const finalOrigin: LatLon = origin ?? { lat: 31.2397, lon: 121.4998 };
    const formatBadge =
      format === 'geojsonl'
        ? 'GeoJSONSeq'
        : format === 'geojson'
          ? 'GeoJSON'
          : 'Overpass JSON';

    const meta: CachedCityMeta = {
      id: cityId,
      name: cityName,
      subtitle: `${formatBadge} · ${seenChunkKeys.size} 個空間區塊`,
      origin: finalOrigin,
      spawn: spawnPose,
      format,
      fileSizeBytes: totalBytes,
      roadCount,
      buildingCount,
      waterCount,
      namedRoadCount,
      chunkCount: seenChunkKeys.size,
      createdAt: Date.now(),
      warning,
    };

    emitProgress('finalizing', '正在儲存城市索引 metadata...', true);
    await saveCityMeta(meta);
    postMsg({ type: 'complete', meta });
  } catch (err) {
    pendingNodes.clear();
    chunkBuffer.clear();
    await clearTempNodes();
    await deleteCachedCity(cityId).catch(() => {});
    const message = err instanceof Error ? err.message : String(err);
    postMsg({ type: 'error', message });
  }
}

self.onmessage = (event: MessageEvent<ImportWorkerRequest>) => {
  const data = event.data;
  if (data?.type === 'start') {
    void runStreamingImport(data);
  }
};
