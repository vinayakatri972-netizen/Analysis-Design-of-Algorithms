import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { CityGraph, createSampleCityGraph, generateRandomCityGraph, ROUTE_METRICS } from '../src/graph.js';
import { MinHeap } from '../src/algorithms/minHeap.js';
import { dijkstra } from '../src/algorithms/dijkstra.js';
import { bellmanFord } from '../src/algorithms/bellmanFord.js';
import { compareAlgorithmsOnGraph, runBenchmarkSuite, runNegativeWeightScenarios } from '../src/benchmark.js';
import { createAppServer } from '../src/server.js';

function invokeServer(server, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = new PassThrough();
    req.method = method;
    req.url = urlPath;

    let statusCode = 200;
    let headers = {};
    const chunks = [];

    const res = new PassThrough();
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      headers = hdrs;
    };
    const origEnd = res.end.bind(res);
    res.end = (chunk) => {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      origEnd();
      resolve({
        status: statusCode,
        headers,
        text: () => Buffer.concat(chunks).toString('utf8'),
        json: () => JSON.parse(Buffer.concat(chunks).toString('utf8'))
      });
    };
    res.on('error', reject);
    server.emit('request', req, res);
  });
}

test('MinHeap pops items in ascending distance order', () => {
  const heap = new MinHeap();
  heap.push({ node: 'C', distance: 12 });
  heap.push({ node: 'A', distance: 3 });
  heap.push({ node: 'B', distance: 7 });
  heap.push({ node: 'D', distance: 3 });

  assert.equal(heap.size, 4);
  assert.equal(heap.pop().distance, 3);
  assert.equal(heap.pop().distance, 3);
  assert.equal(heap.pop().distance, 7);
  assert.equal(heap.pop().distance, 12);
  assert.equal(heap.pop(), null);
  assert.equal(heap.isEmpty(), true);
});

test('MetroGrid City: shortest distance vs most efficient travel-time routes diverge as expected', () => {
  const city = createSampleCityGraph();

  const distCmp = compareAlgorithmsOnGraph(city, 'CS', 'AH', { metric: ROUTE_METRICS.DISTANCE });
  assert.equal(distCmp.distancesMatch, true);
  assert.deepEqual(distCmp.dijkstra.path, ['CS', 'DT', 'SD', 'AH']);
  assert.equal(distCmp.dijkstra.distance, 8);

  const effCmp = compareAlgorithmsOnGraph(city, 'CS', 'AH', { metric: ROUTE_METRICS.EFFICIENCY });
  assert.equal(effCmp.distancesMatch, true);
  assert.deepEqual(effCmp.dijkstra.path, ['CS', 'RP', 'SA', 'IZ', 'AH']);
  assert.ok(effCmp.dijkstra.distance < 15, `Expected expressway route < 15 min, got ${effCmp.dijkstra.distance}`);
});

test('Dijkstra and Bellman-Ford handle trivial same-node and unreachable targets', () => {
  const g = new CityGraph('Small');
  g.addLocation('A').addLocation('B').addLocation('ISOLATED');
  g.addRoad('A', 'B', { distanceKm: 5 }, false);

  const sameD = dijkstra(g, 'A', 'A');
  const sameB = bellmanFord(g, 'A', 'A');
  assert.equal(sameD.found, true);
  assert.equal(sameD.distance, 0);
  assert.deepEqual(sameD.path, ['A']);
  assert.equal(sameB.found, true);
  assert.equal(sameB.distance, 0);

  const unreachD = dijkstra(g, 'A', 'ISOLATED');
  const unreachB = bellmanFord(g, 'A', 'ISOLATED');
  assert.equal(unreachD.found, false);
  assert.equal(unreachB.found, false);
  assert.deepEqual(unreachD.path, []);
  assert.deepEqual(unreachB.path, []);
});

test('Dijkstra rejects negative edge weights while Bellman-Ford solves negative-edge DAGs/potentials', () => {
  const g = new CityGraph('Negative Edge Demo');
  g.addLocation('A').addLocation('B').addLocation('C');
  g.addRoad('A', 'B', { distanceKm: 4, customWeight: 4 }, false);
  g.addRoad('A', 'C', { distanceKm: 5, customWeight: 5 }, false);
  g.addRoad('C', 'B', { distanceKm: 2, customWeight: -3 }, false);

  const dRes = dijkstra(g, 'A', 'B', { metric: ROUTE_METRICS.CUSTOM });
  assert.equal(dRes.status, 'error');
  assert.equal(dRes.found, false);

  const bRes = bellmanFord(g, 'A', 'B', { metric: ROUTE_METRICS.CUSTOM });
  assert.equal(bRes.status, 'ok');
  assert.equal(bRes.found, true);
  assert.equal(bRes.distance, 2);
  assert.deepEqual(bRes.path, ['A', 'C', 'B']);
});

test('Bellman-Ford detects reachable negative-weight cycles', () => {
  const g = new CityGraph('Cycle Graph');
  g.addLocation('S').addLocation('X').addLocation('Y');
  g.addRoad('S', 'X', { distanceKm: 1, customWeight: 1 }, false);
  g.addRoad('X', 'Y', { distanceKm: 2, customWeight: -4 }, false);
  g.addRoad('Y', 'X', { distanceKm: 1, customWeight: 1 }, false);

  const res = bellmanFord(g, 'S', 'Y', { metric: ROUTE_METRICS.CUSTOM });
  assert.equal(res.status, 'negative_cycle');
  assert.equal(res.hasNegativeCycle, true);
  assert.equal(res.found, false);
});

test('Dijkstra and Bellman-Ford produce identical shortest distances on random sparse and dense graphs', () => {
  for (const density of ['sparse', 'dense']) {
    for (const size of [10, 30, 80]) {
      const graph = generateRandomCityGraph(size, { density, seed: size * 17 });
      const cmp = compareAlgorithmsOnGraph(graph, 'V0', `V${size - 1}`, {
        metric: ROUTE_METRICS.DISTANCE
      });
      assert.equal(cmp.distancesMatch, true, `Mismatch on ${density} graph V=${size}`);

      // Also verify Bellman-Ford with earlyExit: false matches
      const fullBf = bellmanFord(graph, 'V0', `V${size - 1}`, { earlyExit: false });
      assert.ok(Math.abs(fullBf.distance - cmp.dijkstra.distance) < 1e-6);
    }
  }
});

test('Benchmark suite and negative weight scenarios run cleanly', () => {
  const suite = runBenchmarkSuite({ sizes: [10, 25, 50], density: 'sparse', trials: 2 });
  assert.equal(suite.results.length, 3);
  for (const row of suite.results) {
    assert.equal(row.allMatched, true);
    assert.ok(row.dijkstraTimeMs >= 0);
    assert.ok(row.bellmanFordTimeMs >= 0);
  }

  const neg = runNegativeWeightScenarios();
  assert.equal(neg.safeNegativeEdgeComparison.dijkstra.status, 'error');
  assert.equal(neg.safeNegativeEdgeComparison.bellmanFord.status, 'ok');
  assert.equal(neg.negativeCycleComparison.bellmanFord.status, 'negative_cycle');
});

test('HTTP server serves dashboard, ESM modules, and API endpoints', async () => {
  const server = createAppServer();

  const htmlRes = await invokeServer(server, 'GET', '/');
  assert.equal(htmlRes.status, 200);
  assert.ok(htmlRes.text().includes('City Route Optimization System'));

  const jsRes = await invokeServer(server, 'GET', '/src/graph.js');
  assert.equal(jsRes.status, 200);
  assert.ok(jsRes.text().includes('export class CityGraph'));

  const routeRes = await invokeServer(server, 'GET', '/api/route?from=CS&to=AH&metric=efficiency');
  assert.equal(routeRes.status, 200);
  const routeJson = routeRes.json();
  assert.equal(routeJson.distancesMatch, true);
  assert.deepEqual(routeJson.dijkstra.path, ['CS', 'RP', 'SA', 'IZ', 'AH']);

  const benchRes = await invokeServer(server, 'GET', '/api/benchmark?density=sparse&sizes=10,20&trials=2');
  assert.equal(benchRes.status, 200);
  const benchJson = benchRes.json();
  assert.equal(benchJson.suite.results.length, 2);
});
