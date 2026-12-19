import test from 'node:test';
import assert from 'node:assert/strict';
import { SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE } from './fallbackData';
import {
  buildOverpassQuery,
  fetchOverpassWithFallback,
  parseImportedOverpassJson,
  readCachedOverpass,
  writeCachedOverpass,
} from './overpass';

test('buildOverpassQuery generates exact required Overpass QL with out geom and +/-0.0055 bbox', () => {
  const q = buildOverpassQuery(31.2397, 121.4998);
  assert.ok(q.startsWith('[out:json][timeout:25];'));
  assert.ok(q.includes('way["highway"]'));
  assert.ok(q.includes('way["building"]'));
  assert.ok(q.includes('way["natural"="water"]'));
  assert.ok(q.includes('way["waterway"="riverbank"]'));
  assert.ok(q.trim().endsWith('out geom;'));
  assert.ok(q.includes('31.234200,121.494300,31.245200,121.505300'));
});

test('fetchOverpassWithFallback tries endpoints in sequence until one succeeds', async () => {
  const called: string[] = [];
  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    called.push(url);
    if (called.length < 3) {
      return new Response('Too Many Requests', { status: 429 });
    }
    return new Response(JSON.stringify(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ];

  const res = await fetchOverpassWithFallback(31.2397, 121.4998, {
    endpoints,
    fetchImpl: mockFetch,
  });

  assert.deepEqual(called, endpoints);
  assert.equal(res.endpoint, endpoints[2]);
  assert.ok(res.data.elements.length > 0);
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

test('parseImportedOverpassJson parses valid Overpass JSON and rejects malformed input', () => {
  const ok = parseImportedOverpassJson(
    JSON.stringify(SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE),
    31.2397,
    121.4998,
  );
  assert.equal(ok.source, 'imported');
  assert.ok(ok.cityData.stats.roadCount > 0);

  assert.throws(() => parseImportedOverpassJson('not-json', 0, 0));
  assert.throws(() => parseImportedOverpassJson(JSON.stringify({ elements: [] }), 0, 0));
});
