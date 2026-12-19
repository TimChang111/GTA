import type { CachedCityMeta, ChunkData, ChunkRecord } from './chunkTypes';
import type { OsmGeomPoint } from './types';

const DB_NAME = 'cn_osm_chunks_v1';
const DB_VERSION = 1;

const STORE_CITIES = 'cities';
const STORE_CHUNKS = 'chunks';
const STORE_TEMP_NODES = 'tempNodes';

export interface TempNodeRecord {
  id: number;
  lat: number;
  lon: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function openChunkDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;

      if (!db.objectStoreNames.contains(STORE_CITIES)) {
        db.createObjectStore(STORE_CITIES, { keyPath: 'id' });
      }

      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'pk' });
        chunkStore.createIndex('by_city', 'cityId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORE_TEMP_NODES)) {
        db.createObjectStore(STORE_TEMP_NODES, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('無法開啟 IndexedDB'));
    };
  });
  return dbPromise;
}

export function makeChunkPk(cityId: string, key: string): string {
  return `${cityId}|${key}`;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB 交易失敗'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB 交易已中止'));
  });
}

export async function saveCityMeta(meta: CachedCityMeta): Promise<void> {
  const db = await openChunkDb();
  const tx = db.transaction(STORE_CITIES, 'readwrite');
  tx.objectStore(STORE_CITIES).put(meta);
  await txDone(tx);
}

export async function getCityMeta(cityId: string): Promise<CachedCityMeta | null> {
  const db = await openChunkDb();
  const tx = db.transaction(STORE_CITIES, 'readonly');
  const req = tx.objectStore(STORE_CITIES).get(cityId);
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve((req.result as CachedCityMeta | undefined) ?? null);
    req.onerror = () => reject(req.error ?? new Error('讀取城市資訊失敗'));
  });
}

export async function listCachedCities(): Promise<CachedCityMeta[]> {
  try {
    const db = await openChunkDb();
    const tx = db.transaction(STORE_CITIES, 'readonly');
    const req = tx.objectStore(STORE_CITIES).getAll();
    const list = await new Promise<CachedCityMeta[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as CachedCityMeta[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('讀取已快取城市清單失敗'));
    });
    list.sort((a, b) => b.createdAt - a.createdAt);
    return list;
  } catch {
    return [];
  }
}

export async function deleteCachedCity(cityId: string): Promise<void> {
  const db = await openChunkDb();
  const tx = db.transaction([STORE_CITIES, STORE_CHUNKS], 'readwrite');
  tx.objectStore(STORE_CITIES).delete(cityId);

  const index = tx.objectStore(STORE_CHUNKS).index('by_city');
  const range = IDBKeyRange.only(cityId);
  const cursorReq = index.openKeyCursor(range);
  cursorReq.onsuccess = () => {
    const cursor = cursorReq.result;
    if (cursor) {
      tx.objectStore(STORE_CHUNKS).delete(cursor.primaryKey);
      cursor.continue();
    }
  };
  await txDone(tx);
}

/**
 * Merges a batch of chunk deltas into IndexedDB, storing each "cx,cz" chunk as an independent small Record.
 * Never loads or serializes the whole city at once.
 */
export async function appendChunkBatch(
  cityId: string,
  batch: Map<string, ChunkData>,
): Promise<void> {
  if (batch.size === 0) return;
  const db = await openChunkDb();
  const tx = db.transaction(STORE_CHUNKS, 'readwrite');
  const store = tx.objectStore(STORE_CHUNKS);

  for (const delta of batch.values()) {
    const pk = makeChunkPk(cityId, delta.key);
    const getReq = store.get(pk);
    getReq.onsuccess = () => {
      const existing = getReq.result as ChunkRecord | undefined;
      if (existing) {
        if (delta.roads.length > 0) existing.roads.push(...delta.roads);
        if (delta.buildings.length > 0) existing.buildings.push(...delta.buildings);
        if (delta.waters.length > 0) existing.waters.push(...delta.waters);
        store.put(existing);
      } else {
        const record: ChunkRecord = {
          pk,
          cityId,
          key: delta.key,
          cx: delta.cx,
          cz: delta.cz,
          roads: delta.roads,
          buildings: delta.buildings,
          waters: delta.waters,
        };
        store.put(record);
      }
    };
  }

  await txDone(tx);
}

export async function getChunkRecord(cityId: string, key: string): Promise<ChunkData | null> {
  const db = await openChunkDb();
  const tx = db.transaction(STORE_CHUNKS, 'readonly');
  const req = tx.objectStore(STORE_CHUNKS).get(makeChunkPk(cityId, key));
  return new Promise((resolve, reject) => {
    req.onsuccess = () => {
      const res = req.result as ChunkRecord | undefined;
      if (!res) {
        resolve(null);
        return;
      }
      resolve({
        key: res.key,
        cx: res.cx,
        cz: res.cz,
        roads: res.roads,
        buildings: res.buildings,
        waters: res.waters,
      });
    };
    req.onerror = () => reject(req.error ?? new Error(`讀取區塊 ${key} 失敗`));
  });
}

export async function putTempNodesBatch(nodes: Map<number, OsmGeomPoint>): Promise<void> {
  if (nodes.size === 0) return;
  const db = await openChunkDb();
  const tx = db.transaction(STORE_TEMP_NODES, 'readwrite');
  const store = tx.objectStore(STORE_TEMP_NODES);
  for (const [id, pt] of nodes.entries()) {
    store.put({ id, lat: pt.lat, lon: pt.lon } satisfies TempNodeRecord);
  }
  await txDone(tx);
}

export async function getTempNodesByIds(
  ids: readonly number[],
  inMemoryCache: Map<number, OsmGeomPoint>,
): Promise<Map<number, OsmGeomPoint>> {
  const out = new Map<number, OsmGeomPoint>();
  const missing: number[] = [];

  for (const id of ids) {
    const cached = inMemoryCache.get(id);
    if (cached) {
      out.set(id, cached);
    } else {
      missing.push(id);
    }
  }

  if (missing.length === 0) return out;

  const db = await openChunkDb();
  const tx = db.transaction(STORE_TEMP_NODES, 'readonly');
  const store = tx.objectStore(STORE_TEMP_NODES);

  await Promise.all(
    missing.map(
      (id) =>
        new Promise<void>((resolve) => {
          const req = store.get(id);
          req.onsuccess = () => {
            const rec = req.result as TempNodeRecord | undefined;
            if (rec) out.set(rec.id, { lat: rec.lat, lon: rec.lon });
            resolve();
          };
          req.onerror = () => resolve();
        }),
    ),
  );

  return out;
}

export async function clearTempNodes(): Promise<void> {
  try {
    const db = await openChunkDb();
    const tx = db.transaction(STORE_TEMP_NODES, 'readwrite');
    tx.objectStore(STORE_TEMP_NODES).clear();
    await txDone(tx);
  } catch {
    // ignore cleanup failures
  }
}
