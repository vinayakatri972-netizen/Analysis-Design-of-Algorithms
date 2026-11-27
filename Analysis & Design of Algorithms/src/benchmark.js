import { generateRandomCityGraph, ROUTE_METRICS } from './graph.js';
import { dijkstra } from './algorithms/dijkstra.js';
import { bellmanFord } from './algorithms/bellmanFord.js';

export const DEFAULT_BENCHMARK_SIZES = [10, 25, 50, 100, 250, 500];

/**
 * Compares Dijkstra and Bellman-Ford on a single graph for a given (source, target).
 */
export function compareAlgorithmsOnGraph(graph, sourceId, targetId = null, options = {}) {
  const { metric = ROUTE_METRICS.DISTANCE, bellmanEarlyExit = true } = options;

  const dijkstraResult = dijkstra(graph, sourceId, targetId, { metric });
  const bellmanResult = bellmanFord(graph, sourceId, targetId, {
    metric,
    earlyExit: bellmanEarlyExit
  });

  const bothSucceeded = dijkstraResult.status === 'ok' && bellmanResult.status === 'ok';
  const distanceDiff =
    bothSucceeded && targetId !== null
      ? Math.abs((dijkstraResult.distance ?? 0) - (bellmanResult.distance ?? 0))
      : 0;

  const distancesMatch = bothSucceeded ? distanceDiff < 1e-6 : false;

  const speedup =
    dijkstraResult.stats.executionTimeMs > 0
      ? Number((bellmanResult.stats.executionTimeMs / dijkstraResult.stats.executionTimeMs).toFixed(2))
      : null;

  return {
    dijkstra: dijkstraResult,
    bellmanFord: bellmanResult,
    distancesMatch,
    speedup
  };
}

/**
 * Benchmarks Dijkstra vs Bellman-Ford across multiple graph sizes and densities.
 * Returns structured metrics for CLI reporting and web chart visualization.
 */
export function runBenchmarkSuite({
  sizes = DEFAULT_BENCHMARK_SIZES,
  density = 'sparse',
  trials = 3,
  metric = ROUTE_METRICS.DISTANCE,
  bellmanEarlyExit = true,
  seedBase = 1000
} = {}) {
  const results = [];

  // Thorough JIT warmup across representative sizes to avoid cold-start spikes
  const warmupGraph = generateRandomCityGraph(40, { density: 'sparse', seed: 99 });
  for (let w = 0; w < 25; w++) {
    dijkstra(warmupGraph, 'V0', 'V39', { metric });
    bellmanFord(warmupGraph, 'V0', 'V39', { metric, earlyExit: bellmanEarlyExit });
  }

  for (let idx = 0; idx < sizes.length; idx++) {
    const vertexCount = sizes[idx];
    let totalEdges = 0;
    let dijkstraTotalMs = 0;
    let bellmanTotalMs = 0;
    let dijkstraRelaxations = 0;
    let bellmanRelaxations = 0;
    let bellmanIterations = 0;
    let allMatched = true;

    for (let t = 0; t < trials; t++) {
      const graph = generateRandomCityGraph(vertexCount, {
        density,
        seed: seedBase + idx * 31 + t
      });
      totalEdges += graph.edgeCount;

      const sourceId = 'V0';
      const targetId = `V${vertexCount - 1}`;

      // Alternate execution order across trials to reduce GC/cache bias
      const cmp =
        t % 2 === 0
          ? compareAlgorithmsOnGraph(graph, sourceId, targetId, { metric, bellmanEarlyExit })
          : (() => {
              const bellmanResult = bellmanFord(graph, sourceId, targetId, {
                metric,
                earlyExit: bellmanEarlyExit
              });
              const dijkstraResult = dijkstra(graph, sourceId, targetId, { metric });
              const distancesMatch =
                dijkstraResult.status === 'ok' &&
                bellmanResult.status === 'ok' &&
                Math.abs(dijkstraResult.distance - bellmanResult.distance) < 1e-6;
              return { dijkstra: dijkstraResult, bellmanFord: bellmanResult, distancesMatch };
            })();

      dijkstraTotalMs += cmp.dijkstra.stats.executionTimeMs;
      bellmanTotalMs += cmp.bellmanFord.stats.executionTimeMs;
      dijkstraRelaxations += cmp.dijkstra.stats.relaxations;
      bellmanRelaxations += cmp.bellmanFord.stats.relaxations;
      bellmanIterations += cmp.bellmanFord.stats.iterations;
      if (!cmp.distancesMatch) {
        allMatched = false;
      }
    }

    const avgEdges = Math.round(totalEdges / trials);
    const avgDijkstraMs = Number((dijkstraTotalMs / trials).toFixed(4));
    const avgBellmanMs = Number((bellmanTotalMs / trials).toFixed(4));
    const avgDijkstraRelax = Math.round(dijkstraRelaxations / trials);
    const avgBellmanRelax = Math.round(bellmanRelaxations / trials);
    const avgBellmanIter = Number((bellmanIterations / trials).toFixed(1));
    const speedup = avgDijkstraMs > 0 ? Number((avgBellmanMs / avgDijkstraMs).toFixed(2)) : null;

    results.push({
      vertices: vertexCount,
      edges: avgEdges,
      density,
      trials,
      dijkstraTimeMs: avgDijkstraMs,
      bellmanFordTimeMs: avgBellmanMs,
      dijkstraRelaxations: avgDijkstraRelax,
      bellmanFordRelaxations: avgBellmanRelax,
      bellmanFordIterations: avgBellmanIter,
      speedup,
      allMatched
    });
  }

  return {
    density,
    metric,
    bellmanEarlyExit,
    trials,
    results
  };
}

/**
 * Demonstrates Bellman-Ford's advantage on graphs with negative weights
 * (e.g., EV regenerative braking credits or toll subsidies) and negative-cycle detection.
 */
export function runNegativeWeightScenarios() {
  const safeNegGraph = generateRandomCityGraph(15, {
    density: 'sparse',
    seed: 777,
    allowNegativeEdges: true,
    includeNegativeCycle: false
  });
  // Ensure at least one negative edge exists in customWeight
  if (!safeNegGraph.hasNegativeEdge(ROUTE_METRICS.CUSTOM)) {
    safeNegGraph.addRoad('V0', 'V3', { distanceKm: 2, customWeight: -1.5, roadName: 'EV Downhill Rebate' }, false);
  }

  const cycleGraph = generateRandomCityGraph(8, {
    density: 'sparse',
    seed: 888,
    allowNegativeEdges: true,
    includeNegativeCycle: true
  });

  return {
    safeNegativeEdgeComparison: compareAlgorithmsOnGraph(safeNegGraph, 'V0', 'V14', {
      metric: ROUTE_METRICS.CUSTOM
    }),
    negativeCycleComparison: compareAlgorithmsOnGraph(cycleGraph, 'V0', 'V7', {
      metric: ROUTE_METRICS.CUSTOM
    })
  };
}
