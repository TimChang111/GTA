import test from 'node:test';
import assert from 'node:assert/strict';
import { OVERPASS_ENDPOINTS } from './cities';
import { SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE } from './fallbackData';
import {
  PER_ENDPOINT_TIMEOUT_MS,
  buildOverpassQuery,
  fetchOverpassWithFallback,
  parseImportedOverpassJson,
  readCachedOverpass,
  writeCachedOverpass,
} from './overpass';

test('buildOverpassQuery generates exact simplified Overpass QL with +/-0.0045 bbox and out body geom', () => {
  const q = buildOverpassQuery(31.2397, 121.4998);
  assert.ok(q.startsWith('[out:json][timeout:25];'));
  assert.ok(
    q.includes(
      'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service)$"](31.235200,121.495300,31.244200,121.504300);',
    ),
  );
  assert.ok(q.includes('way["building"](31.235200,121.495300,31.244200,121.504300);'));
  assert.ok(q.includes('way["natural"="water"](31.235200,121.495300,31.244200,121.504300);'));
  assert.ok(q.trim().endsWith('out body geom;'));
  assert.equal(PER_ENDPOINT_TIMEOUT_MS, 25000);
});

test('OVERPASS_ENDPOINTS contains the 4 required mirror URLs in exact order', () => {
  assert.deepEqual([...OVERPASS_ENDPOINTS], [
    'https://overpass-api.de/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter',
    'https://z.overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ]);
});

test('fetchOverpassWithFallback uses strict POST form header, urlencoded body, polls 4 mirrors in order, and logs HTTP status', async () => {
  const called: string[] = [];
  const progressMessages: string[] = [];

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    called.push(url);

    assert.equal(init?.method, 'POST');
    assert.deepEqual(init?.headers, {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
    });
    assert.ok(typeof init?.body === 'string' && init.body.startsWith('data='));
    assert.ok(init?.signal instanceof AbortSignal);

    if (called.length === 1) {
      return new Response('Gateway Time-out', { status: 504, statusText: 'Gateway Timeout' });
    }
    if (called.length === 2) {
      return new Response('Too Many Requests', { status: 429, statusText: 'Too Many Requests' });
    }
    if (called.length === 3) {
      throw new TypeError('Failed to fetch');
    }
    return new Response(JSON.stringify(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const res = await fetchOverpassWithFallback(31.2397, 121.4998, {
    fetchImpl: mockFetch,
    onProgress: (msg) => progressMessages.push(msg),
  });

  assert.deepEqual(called, [...OVERPASS_ENDPOINTS]);
  assert.equal(res.endpoint, OVERPASS_ENDPOINTS[3]);
  assert.ok(res.data.elements.length > 0);
  assert.ok(progressMessages.some((m) => m.includes('HTTP 504')));
  assert.ok(progressMessages.some((m) => m.includes('HTTP 429')));
  assert.ok(progressMessages.some((m) => m.includes('Failed to fetch')));
});

test('fetchOverpassWithFallback extracts clean error message from HTTP 200 XML/HTML OSM3S error pages', async () => {
  const xmlError =
    '<?xml version="1.0" encoding="UTF-8"?><html><body><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file or directory</p></body></html>';
  const mockFetch = (async () =>
    new Response(xmlError, { status: 200, headers: { 'Content-Type': 'text/html' } })) as typeof fetch;

  await assert.rejects(
    () =>
      fetchOverpassWithFallback(31.2397, 121.4998, {
        endpoints: ['https://overpass.private.coffee/api/interpreter'],
        fetchImpl: mockFetch,
      }),
    /HTTP 200 回傳非 JSON（runtime error: open64: 2 No such file or directory）/,
  );
});

test('localStorage cache write and read roundtrip works cleanly', () => {
  const map = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  const ok = writeCachedOverpass(31.2397, 121.4998, SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE, fakeStorage);
  assert.equal(ok, true);

  const loaded = readCachedOverpass(31.2397, 121.4998, fakeStorage);
  assert.ok(loaded !== null);
  assert.equal(loaded!.elements.length, SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE.elements.length);
});

test('parseImportedOverpassJson supports Overpass out geom, separated node+way format, and GeoJSON FeatureCollection', () => {
  // 1) Overpass out geom
  const ok = parseImportedOverpassJson(
    JSON.stringify(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE),
    31.2397,
    121.4998,
  );
  assert.equal(ok.source, 'imported');
  assert.ok(ok.cityData.stats.roadCount > 0);
  assert.ok(ok.notice?.includes('Overpass JSON'));

  // 2) Separated node + way.nodes Overpass format (mean center computed automatically)
  const separated = {
    version: 0.6,
    elements: [
      { type: 'node', id: 1, lat: 30.0, lon: 120.0 },
      { type: 'node', id: 2, lat: 30.002, lon: 120.002 },
      { type: 'node', id: 3, lat: 30.001, lon: 120.0 },
      { type: 'node', id: 4, lat: 30.001, lon: 120.001 },
      { type: 'node', id: 5, lat: 30.002, lon: 120.001 },
      { type: 'node', id: 6, lat: 30.002, lon: 120.0 },
      {
        type: 'way',
        id: 100,
        nodes: [1, 2],
        tags: { highway: 'primary', name: '人民大道' },
      },
      {
        type: 'way',
        id: 101,
        nodes: [3, 4, 5, 6, 3],
        tags: { building: 'yes', height: '24' },
      },
    ],
  };
  const sepRes = parseImportedOverpassJson(JSON.stringify(separated), 0, 0);
  assert.equal(sepRes.source, 'imported');
  assert.equal(sepRes.cityData.stats.roadCount, 1);
  assert.equal(sepRes.cityData.stats.buildingCount, 1);
  assert.equal(sepRes.cityData.spawn.roadName, '人民大道');
  assert.ok(sepRes.notice?.includes('平均中心'));

  // Verify arithmetic mean of resolved way coords:
  // way 100: (30.0,120.0), (30.002,120.002)
  // way 101: (30.001,120.0), (30.001,120.001), (30.002,120.001), (30.002,120.0), (30.001,120.0)
  const expectedLat = (30.0 + 30.002 + 30.001 + 30.001 + 30.002 + 30.002 + 30.001) / 7;
  const expectedLon = (120.0 + 120.002 + 120.0 + 120.001 + 120.001 + 120.0 + 120.0) / 7;
  assert.ok(Math.abs(sepRes.cityData.origin.lat - expectedLat) < 1e-6);
  assert.ok(Math.abs(sepRes.cityData.origin.lon - expectedLon) < 1e-6);

  // 3) GeoJSON FeatureCollection
  const geojson = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { highway: 'secondary', name: '中山路' },
        geometry: {
          type: 'LineString',
          coordinates: [
            [121.49, 31.23],
            [121.50, 31.23],
            [121.50, 31.24],
          ],
        },
      },
      {
        type: 'Feature',
        properties: { building: 'yes', 'building:levels': 8 },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [121.494, 31.232],
              [121.496, 31.232],
              [121.496, 31.234],
              [121.494, 31.234],
              [121.494, 31.232],
            ],
          ],
        },
      },
    ],
  };
  const gjRes = parseImportedOverpassJson(JSON.stringify(geojson), 0, 0);
  assert.equal(gjRes.source, 'imported');
  assert.equal(gjRes.cityData.stats.roadCount, 1);
  assert.equal(gjRes.cityData.stats.buildingCount, 1);
  assert.equal(gjRes.cityData.spawn.roadName, '中山路');
  assert.equal(gjRes.cityData.buildings[0].height, 25.6);
  assert.ok(gjRes.notice?.includes('GeoJSON'));

  assert.throws(() => parseImportedOverpassJson('not-json', 0, 0));
  assert.throws(() => parseImportedOverpassJson(JSON.stringify({ elements: [] }), 0, 0));
  assert.throws(() =>
    parseImportedOverpassJson(JSON.stringify({ type: 'FeatureCollection', features: [] }), 0, 0),
  );
});
