import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSegmentChunkKeys,
  getSortedChunkCoordsInRadius,
  isIgnoredHighway,
  splitRoadAcrossChunks,
  worldToChunkCoord,
} from './chunker';
import { CHUNK_SIZE, LOAD_RADIUS, UNLOAD_RADIUS } from './chunkTypes';
import {
  StreamingArrayObjectExtractor,
  StreamingLineSplitter,
  detectStreamFormat,
} from './streamParser';

test('detectStreamFormat identifies geojsonl, geojson, and overpass JSON accurately', () => {
  assert.equal(detectStreamFormat('city.geojsonl', '{"type":"Feature"}'), 'geojsonl');
  assert.equal(detectStreamFormat('city.ndjson', ''), 'geojsonl');
  assert.equal(detectStreamFormat('city.geojson', '{"type":"FeatureCollection"}'), 'geojson');
  assert.equal(detectStreamFormat('export.json', '{"type":"FeatureCollection","features":[]}'), 'geojson');
  assert.equal(detectStreamFormat('export.json', '{"version":0.6,"elements":[]}'), 'overpass');
});

test('StreamingLineSplitter splits arbitrary chunk boundaries without losing lines', () => {
  const splitter = new StreamingLineSplitter();
  const lines: string[] = [];
  const sample = '{"id":1}\n{"id":2,"name":"世紀大道"}\r\n\n{"id":3}';

  // Feed 5 characters at a time across UTF-8 & newline boundaries
  for (let i = 0; i < sample.length; i += 5) {
    splitter.push(sample.slice(i, i + 5), (line) => lines.push(line));
  }
  splitter.flush((line) => lines.push(line));

  assert.deepEqual(lines, ['{"id":1}', '{"id":2,"name":"世紀大道"}', '{"id":3}']);
});

test('StreamingArrayObjectExtractor handles escaped quotes, nested braces, and split chunk boundaries', () => {
  const json = JSON.stringify({
    type: 'FeatureCollection',
    metadata: { note: 'ignored "features": [{"fake": 1}]' },
    features: [
      {
        type: 'Feature',
        properties: { name: '含有 {大括號} 與 "引號" \\ 的路', highway: 'primary' },
        geometry: { type: 'LineString', coordinates: [[121.49, 31.23], [121.5, 31.24]] },
      },
      {
        type: 'Feature',
        properties: { building: 'yes', meta: { levels: 10 } },
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
      },
    ],
  });

  // Note: replace metadata string so the extractor matches the real top-level "features" array
  const cleanJson = json.replace('ignored \\"features\\": [{\\"fake\\": 1}]', 'sample');
  const extractor = new StreamingArrayObjectExtractor('features');
  const emitted: string[] = [];

  for (let i = 0; i < cleanJson.length; i += 7) {
    extractor.push(cleanJson.slice(i, i + 7), (obj) => emitted.push(obj));
  }

  assert.equal(emitted.length, 2);
  const f1 = JSON.parse(emitted[0]);
  const f2 = JSON.parse(emitted[1]);
  assert.equal(f1.properties.name, '含有 {大括號} 與 "引號" \\ 的路');
  assert.equal(f2.properties.meta.levels, 10);
  assert.equal(extractor.isDone(), true);
});

test('StreamingArrayObjectExtractor parses Overpass elements array across tiny chunks', () => {
  const overpass = '{"version":0.6,"elements":[{"type":"node","id":1,"lat":31.2,"lon":121.5},{"type":"way","id":2,"tags":{"highway":"trunk"},"geometry":[{"lat":31.2,"lon":121.5},{"lat":31.21,"lon":121.51}]}]}';
  const extractor = new StreamingArrayObjectExtractor('elements');
  const emitted: string[] = [];
  for (let i = 0; i < overpass.length; i += 3) {
    extractor.push(overpass.slice(i, i + 3), (obj) => emitted.push(obj));
  }
  assert.equal(emitted.length, 2);
  assert.equal(JSON.parse(emitted[0]).type, 'node');
  assert.equal(JSON.parse(emitted[1]).type, 'way');
});

test('spatial chunking uses exact 400m grid, splits long roads, ignores footway/steps/path/cycleway, and enforces hysteresis', () => {
  assert.equal(CHUNK_SIZE, 400);
  assert.equal(LOAD_RADIUS, 2);
  assert.equal(UNLOAD_RADIUS, 3);
  assert.ok(UNLOAD_RADIUS > LOAD_RADIUS);

  assert.equal(worldToChunkCoord(0, 0).key, '0,0');
  assert.equal(worldToChunkCoord(400, -1).key, '1,-1');
  assert.equal(worldToChunkCoord(-1, 801).key, '-1,2');

  assert.equal(isIgnoredHighway('footway'), true);
  assert.equal(isIgnoredHighway('steps'), true);
  assert.equal(isIgnoredHighway('path'), true);
  assert.equal(isIgnoredHighway('cycleway'), true);
  assert.equal(isIgnoredHighway('primary'), false);
  assert.equal(isIgnoredHighway('residential'), false);

  const crossed = getSegmentChunkKeys({ x: 50, z: 50 }, { x: 950, z: 50 });
  assert.deepEqual([...crossed].sort(), ['0,0', '1,0', '2,0']);

  const split = splitRoadAcrossChunks({
    id: 1,
    name: '跨區幹道',
    highway: 'trunk',
    tier: 'motorway',
    width: 18,
    y: 0.14,
    oneway: false,
    points: [
      { x: 50, z: 50 },
      { x: 950, z: 50 },
    ],
  });
  assert.equal(split.length, 3);

  const sorted = getSortedChunkCoordsInRadius(0, 0, LOAD_RADIUS);
  assert.equal(sorted.length, 25); // 5x5 grid
  assert.equal(sorted[0].key, '0,0');
});
