import { BBOX_HALF_SPAN, OVERPASS_ENDPOINTS } from './cities';
import { getOfflineFallbackForCoords } from './fallbackData';
import { inferOriginFromOverpass, parseOverpassData } from './geo';
import type { LoadCityResult, OsmOverpassResponse } from './types';

const CACHE_PREFIX = 'cn_osm_city_v1:';
const CACHE_INDEX_KEY = 'cn_osm_city_v1_index';
const MAX_CACHED_ENTRIES = 6;
const PER_ENDPOINT_TIMEOUT_MS = 8500;

export function buildOverpassQuery(lat: number, lon: number, halfSpan = BBOX_HALF_SPAN): string {
  const south = (lat - halfSpan).toFixed(6);
  const west = (lon - halfSpan).toFixed(6);
  const north = (lat + halfSpan).toFixed(6);
  const east = (lon + halfSpan).toFixed(6);
  const bbox = `${south},${west},${north},${east}`;

  return [
    '[out:json][timeout:25];',
    '(',
    `  way["highway"](${bbox});`,
    `  way["building"](${bbox});`,
    `  way["natural"="water"](${bbox});`,
    `  way["waterway"="riverbank"](${bbox});`,
    ');',
    'out geom;',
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
    options.onProgress?.(`正在從節點 ${i + 1}/${endpoints.length} (${hostLabel}) 抓取 OSM 路網...`);

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), PER_ENDPOINT_TIMEOUT_MS);

    try {
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json',
        },
        body,
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = (await res.json()) as OsmOverpassResponse;
      if (!json || !Array.isArray(json.elements)) {
        throw new Error('無效的 Overpass JSON 格式');
      }
      if (json.elements.length === 0) {
        throw new Error('該座標範圍內無 OSM 道路或建築資料');
      }

      return { data: json, endpoint };
    } catch (err) {
      if (options.signal?.aborted) {
        throw new Error('載入已取消');
      }
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${hostLabel}: ${msg}`);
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
    const fallback = getOfflineFallbackForCoords(lat, lon);
    if (fallback) {
      return {
        cityData: parseOverpassData(fallback.data, fallback.lat, fallback.lon),
        source: 'offline-sample',
        notice: `Overpass 節點暫時忙碌，已載入${fallback.name}真實座標離線備份資料（可隨時點擊重新抓取或匯入 JSON）。`,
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
  let parsed: OsmOverpassResponse;
  try {
    parsed = JSON.parse(rawText) as OsmOverpassResponse;
  } catch {
    throw new Error('檔案不是有效的 JSON 格式，請匯入 Overpass API 回傳的 .json 檔。');
  }

  if (!parsed || !Array.isArray(parsed.elements) || parsed.elements.length === 0) {
    throw new Error('JSON 缺少 elements 陣列或內容為空，請確認查詢包含 out geom;。');
  }

  const inferred = inferOriginFromOverpass(parsed);
  if (!inferred) {
    throw new Error('找不到帶有 geometry 經緯度陣列的道路或建築，請確認 Overpass 查詢結尾為 out geom;。');
  }

  const originLat = inferred.lat ?? fallbackLat;
  const originLon = inferred.lon ?? fallbackLon;
  const cityData = parseOverpassData(parsed, originLat, originLon);

  if (cityData.stats.roadCount === 0 && cityData.stats.buildingCount === 0) {
    throw new Error('此 JSON 檔中沒有可渲染的 highway 或 building 要素。');
  }

  return {
    cityData,
    source: 'imported',
    notice: `已匯入離線檔案（中心座標 ${originLat.toFixed(4)}, ${originLon.toFixed(4)}）`,
  };
}
