import { BBOX_HALF_SPAN, OVERPASS_ENDPOINTS } from './cities';
import { getOfflineFallbackForCoords } from './fallbackData';
import {
  convertGeoJsonToOverpass,
  inferOriginFromOverpass,
  parseOverpassData,
} from './geo';
import type { LoadCityResult, OsmOverpassResponse } from './types';

const CACHE_PREFIX = 'cn_osm_city_v2:';
const CACHE_INDEX_KEY = 'cn_osm_city_v2_index';
const MAX_CACHED_ENTRIES = 6;
export const PER_ENDPOINT_TIMEOUT_MS = 25000;

export function buildOverpassQuery(lat: number, lon: number, halfSpan = BBOX_HALF_SPAN): string {
  const south = (lat - halfSpan).toFixed(6);
  const west = (lon - halfSpan).toFixed(6);
  const north = (lat + halfSpan).toFixed(6);
  const east = (lon + halfSpan).toFixed(6);
  const bbox = `${south},${west},${north},${east}`;

  return [
    '[out:json][timeout:25];',
    '(',
    `  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service)$"](${bbox});`,
    `  way["building"](${bbox});`,
    `  way["natural"="water"](${bbox});`,
    ');',
    'out body geom;',
  ].join('\n');
}

export function getCacheKey(lat: number, lon: number): string {
  return `${CACHE_PREFIX}${lat.toFixed(4)}_${lon.toFixed(4)}`;
}

export function readCachedOverpass(
  lat: number,
  lon: number,
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): OsmOverpassResponse | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(getCacheKey(lat, lon));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OsmOverpassResponse;
    if (parsed && Array.isArray(parsed.elements) && parsed.elements.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCachedOverpass(
  lat: number,
  lon: number,
  data: OsmOverpassResponse,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = typeof window !== 'undefined'
    ? window.localStorage
    : null,
): boolean {
  if (!storage) return false;
  const key = getCacheKey(lat, lon);
  // Strip unused non-way metadata to keep cache compact and stay within localStorage limits
  const compact: OsmOverpassResponse = {
    version: data.version ?? 0.6,
    elements: data.elements
      .filter((el) => el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2)
      .map((el) => ({
        type: 'way',
        id: el.id,
        tags: el.tags,
        geometry: el.geometry,
      })),
  };

  let serialized: string;
  try {
    serialized = JSON.stringify(compact);
  } catch {
    return false;
  }

  let index: string[] = [];
  try {
    const rawIdx = storage.getItem(CACHE_INDEX_KEY);
    if (rawIdx) index = JSON.parse(rawIdx) as string[];
  } catch {
    index = [];
  }

  const updateIndex = () => {
    const next = [key, ...index.filter((k) => k !== key)];
    while (next.length > MAX_CACHED_ENTRIES) {
      const evicted = next.pop();
      if (evicted) {
        try {
          storage.removeItem(evicted);
        } catch {
          // ignore
        }
      }
    }
    try {
      storage.setItem(CACHE_INDEX_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  try {
    storage.setItem(key, serialized);
    updateIndex();
    return true;
  } catch {
    // Evict oldest cached cities and retry once
    while (index.length > 0) {
      const oldest = index.pop();
      if (oldest) {
        try {
          storage.removeItem(oldest);
        } catch {
          // ignore
        }
      }
      try {
        storage.setItem(key, serialized);
        updateIndex();
        return true;
      } catch {
        // continue evicting
      }
    }
    return false;
  }
}

export function clearCityCache(
  lat: number,
  lon: number,
  storage: Pick<Storage, 'removeItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    storage.removeItem(getCacheKey(lat, lon));
  } catch {
    // ignore
  }
}

export interface FetchCityOptions {
  forceRefresh?: boolean;
  endpoints?: readonly string[];
  fetchImpl?: typeof fetch;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
}

export async function fetchOverpassWithFallback(
  lat: number,
  lon: number,
  options: FetchCityOptions = {},
): Promise<{ data: OsmOverpassResponse; endpoint: string }> {
  const endpoints = options.endpoints ?? OVERPASS_ENDPOINTS;
  const fetchFn = options.fetchImpl ?? fetch;
  const query = buildOverpassQuery(lat, lon);
  const body = `data=${encodeURIComponent(query)}`;
  const errors: string[] = [];

  for (let i = 0; i < endpoints.length; i++) {
    const endpoint = endpoints[i];
    const hostLabel = endpoint.replace(/^https?:\/\//, '').split('/')[0];
    const prevSummary = errors.length > 0 ? `（前一節點錯誤：${errors[errors.length - 1]}）` : '';
    options.onProgress?.(
      `正在從節點 ${i + 1}/${endpoints.length} (${hostLabel}) 抓取 OSM 路網...${prevSummary}`,
    );

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, PER_ENDPOINT_TIMEOUT_MS);

    try {
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        const statusText = res.statusText ? ` ${res.statusText}` : '';
        throw new Error(`HTTP ${res.status}${statusText}`);
      }

      const rawText = await res.text();
      let json: OsmOverpassResponse;
      try {
        json = JSON.parse(rawText) as OsmOverpassResponse;
      } catch {
        const errMatch = rawText.match(/Error<\/strong>:\s*([^<]+)/i);
        const snippet = errMatch
          ? errMatch[1].trim()
          : rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
        throw new Error(`HTTP ${res.status} 回傳非 JSON（${snippet || '空白內容'}）`);
      }

      if (!json || !Array.isArray(json.elements)) {
        throw new Error('無效的 Overpass JSON 格式');
      }
      if (json.elements.length === 0) {
        throw new Error('HTTP 200 但範圍內無道路/建築資料');
      }

      return { data: json, endpoint };
    } catch (err) {
      if (options.signal?.aborted) {
        throw new Error('載入已取消');
      }
      const msg = timedOut
        ? `逾時 (${PER_ENDPOINT_TIMEOUT_MS / 1000}s)`
        : err instanceof Error
          ? err.message
          : String(err);
      const entry = `${hostLabel}: ${msg}`;
      errors.push(entry);
      options.onProgress?.(`節點 ${i + 1}/${endpoints.length} 失敗 — ${entry}`);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw new Error(`所有 Overpass 節點皆無法連線 (${errors.join('；')})`);
}

export async function loadCityOverpassData(
  lat: number,
  lon: number,
  options: FetchCityOptions = {},
): Promise<LoadCityResult> {
  if (!options.forceRefresh) {
    const cached = readCachedOverpass(lat, lon);
    if (cached) {
      options.onProgress?.('從本機快取載入 OSM 路網...');
      return {
        cityData: parseOverpassData(cached, lat, lon),
        source: 'cache',
      };
    }
  }

  try {
    const { data, endpoint } = await fetchOverpassWithFallback(lat, lon, options);
    writeCachedOverpass(lat, lon, data);
    return {
      cityData: parseOverpassData(data, lat, lon),
      source: 'live',
      endpointUsed: endpoint,
    };
  } catch (err) {
    if (options.signal?.aborted) {
      throw err;
    }
    const errDetail = err instanceof Error ? err.message : String(err);
    const fallback = getOfflineFallbackForCoords(lat, lon);
    if (fallback) {
      return {
        cityData: parseOverpassData(fallback.data, fallback.lat, fallback.lon),
        source: 'offline-sample',
        notice: `已退回${fallback.name}離線備份。原因：${errDetail}`,
      };
    }
    throw err;
  }
}

export function parseImportedOverpassJson(
  rawText: string,
  fallbackLat: number,
  fallbackLon: number,
): LoadCityResult {
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    throw new Error('檔案不是有效的 JSON 格式，請匯入 Overpass JSON 或 GeoJSON 檔。');
  }

  if (!rawJson || typeof rawJson !== 'object') {
    throw new Error('JSON 根節點無效，請匯入 Overpass JSON 或 GeoJSON FeatureCollection。');
  }

  const candidate = rawJson as {
    type?: string;
    features?: unknown[];
    elements?: unknown[];
  };

  let overpassData: OsmOverpassResponse;
  let formatLabel = 'Overpass JSON';

  if (candidate.type === 'FeatureCollection' && Array.isArray(candidate.features)) {
    if (candidate.features.length === 0) {
      throw new Error('GeoJSON FeatureCollection 的 features 陣列為空。');
    }
    overpassData = convertGeoJsonToOverpass(candidate);
    formatLabel = 'GeoJSON';
  } else if (Array.isArray(candidate.elements)) {
    if (candidate.elements.length === 0) {
      throw new Error('Overpass JSON 的 elements 陣列為空。');
    }
    overpassData = candidate as OsmOverpassResponse;
  } else {
    throw new Error('無法識別檔案格式：需為 Overpass JSON（含 elements）或 GeoJSON（FeatureCollection）。');
  }

  const inferred = inferOriginFromOverpass(overpassData);
  if (!inferred) {
    throw new Error(
      '找不到有效的座標幾何。若為 Overpass JSON，請確認查詢包含 out geom; 或同時包含 node 與 way 資料。',
    );
  }

  const originLat = inferred.lat ?? fallbackLat;
  const originLon = inferred.lon ?? fallbackLon;
  const cityData = parseOverpassData(overpassData, originLat, originLon);

  if (cityData.stats.roadCount === 0 && cityData.stats.buildingCount === 0) {
    throw new Error('此檔案中沒有可渲染的 highway 或 building 要素。');
  }

  return {
    cityData,
    source: 'imported',
    notice: `已匯入 ${formatLabel}（道路 ${cityData.stats.roadCount} 條 · 建築 ${cityData.stats.buildingCount} 棟 · 平均中心 ${originLat.toFixed(4)}, ${originLon.toFixed(4)}）`,
  };
}
