import { createSampleCityGraph, ROUTE_METRICS } from './graph.js';
import { compareAlgorithmsOnGraph, runBenchmarkSuite, runNegativeWeightScenarios } from './benchmark.js';

function parseArgs(argv) {
  const args = {
    from: 'CS',
    to: 'AH',
    metric: null,
    benchmark: false,
    sizes: [10, 25, 50, 100, 250, 500, 1000],
    density: 'both',
    trials: 3,
    json: false
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--from' && argv[i + 1]) {
      args.from = argv[++i];
    } else if (token === '--to' && argv[i + 1]) {
      args.to = argv[++i];
    } else if (token === '--metric' && argv[i + 1]) {
      args.metric = argv[++i];
    } else if (token === '--benchmark') {
      args.benchmark = true;
    } else if (token === '--sizes' && argv[i + 1]) {
      args.sizes = argv[++i]
        .split(',')
        .map((n) => Number(n.trim()))
        .filter((n) => Number.isInteger(n) && n >= 2);
    } else if (token === '--density' && argv[i + 1]) {
      args.density = argv[++i];
    } else if (token === '--trials' && argv[i + 1]) {
      args.trials = Math.max(1, Number(argv[++i]) || 3);
    } else if (token === '--json') {
      args.json = true;
    }
  }
  return args;
}

function formatTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length))
  );
  const line = (cells) =>
    '| ' + cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join(' | ') + ' |';
  const sep = '|-' + widths.map((w) => '-'.repeat(w)).join('-|-') + '-|';
  return [line(headers), sep, ...rows.map(line)].join('\n');
}

function printCityRouteComparison(city, from, to, metric, label) {
  const cmp = compareAlgorithmsOnGraph(city, from, to, { metric });
  const unit = metric === ROUTE_METRICS.EFFICIENCY ? 'min' : 'km';

  console.log(`\n=== ${label} (${city.nodes.get(from)?.name} -> ${city.nodes.get(to)?.name}) ===`);
  if (!cmp.dijkstra.found) {
    console.log('No route found between the selected locations.');
    return;
  }

  const routeNames = cmp.dijkstra.path.map((id) => `${id} (${city.nodes.get(id)?.name})`).join(' -> ');
  console.log(`Optimal Route : ${routeNames}`);
  console.log(`Total Cost    : ${cmp.dijkstra.distance.toFixed(2)} ${unit}`);

  const totalDist = cmp.dijkstra.edges.reduce((acc, e) => acc + e.distanceKm, 0);
  const totalTime = cmp.dijkstra.edges.reduce((acc, e) => acc + e.travelTimeMin, 0);
  console.log(`Trip Summary  : ${totalDist.toFixed(2)} km | ${totalTime.toFixed(2)} min | ${cmp.dijkstra.edges.length} road segments`);

  console.log('\nTurn-by-Turn Segments:');
  const segRows = cmp.dijkstra.edges.map((e, idx) => [
    idx + 1,
    `${e.from} -> ${e.to}`,
    e.roadName,
    `${e.distanceKm.toFixed(2)} km`,
    `${e.speedLimitKmh} km/h (x${e.trafficFactor})`,
    `${e.travelTimeMin.toFixed(2)} min`
  ]);
  console.log(formatTable(['#', 'Leg', 'Road', 'Distance', 'Traffic', 'Est. Time'], segRows));

  console.log('\nAlgorithm Execution Comparison:');
  const algoRows = [
    [
      'Dijkstra (Min-Heap)',
      `${cmp.dijkstra.distance.toFixed(4)} ${unit}`,
      `${cmp.dijkstra.stats.executionTimeMs.toFixed(4)} ms`,
      cmp.dijkstra.stats.relaxations,
      cmp.dijkstra.stats.successfulRelaxations,
      `O((V+E) log V)`
    ],
    [
      'Bellman-Ford',
      `${cmp.bellmanFord.distance.toFixed(4)} ${unit}`,
      `${cmp.bellmanFord.stats.executionTimeMs.toFixed(4)} ms`,
      cmp.bellmanFord.stats.relaxations,
      cmp.bellmanFord.stats.successfulRelaxations,
      `O(V * E)`
    ]
  ];
  console.log(
    formatTable(
      ['Algorithm', 'Shortest Cost', 'Time', 'Relaxations', 'Updates', 'Complexity'],
      algoRows
    )
  );
  console.log(`Exact Distance Match: ${cmp.distancesMatch ? 'YES' : 'NO'}`);
}

function printBenchmarkSection(suite) {
  console.log(`\n=== Performance Benchmark: ${suite.density.toUpperCase()} City Graphs (avg over ${suite.trials} trials) ===`);
  const rows = suite.results.map((r) => [
    r.vertices,
    r.edges,
    `${r.dijkstraTimeMs.toFixed(4)} ms`,
    `${r.bellmanFordTimeMs.toFixed(4)} ms`,
    r.dijkstraRelaxations,
    r.bellmanFordRelaxations,
    r.bellmanFordIterations,
    r.speedup !== null ? `${r.speedup}x` : 'N/A',
    r.allMatched ? 'PASS' : 'MISMATCH'
  ]);
  console.log(
    formatTable(
      ['Vertices (V)', 'Edges (E)', 'Dijkstra Time', 'Bellman-Ford Time', 'D-Relax', 'BF-Relax', 'BF-Passes', 'BF/D Ratio', 'Verified'],
      rows
    )
  );
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const city = createSampleCityGraph();

  const densities = args.density === 'both' ? ['sparse', 'dense'] : [args.density];
  const benchmarkSuites = densities.map((density) =>
    runBenchmarkSuite({
      sizes: density === 'dense' ? args.sizes.filter((s) => s <= 500) : args.sizes,
      density,
      trials: args.trials
    })
  );
  const negDemo = runNegativeWeightScenarios();

  if (args.json) {
    const metrics = args.metric ? [args.metric] : [ROUTE_METRICS.DISTANCE, ROUTE_METRICS.EFFICIENCY];
    const cityComparisons = metrics.map((m) =>
      compareAlgorithmsOnGraph(city, args.from, args.to, { metric: m })
    );
    console.log(JSON.stringify({ cityComparisons, benchmarkSuites, negDemo }, null, 2));
    return;
  }

  console.log('======================================================================');
  console.log('   CITY ROUTE OPTIMIZATION SYSTEM: DIJKSTRA vs BELLMAN-FORD');
  console.log('======================================================================');
  console.log(`City Network: ${city.name} (${city.vertexCount} locations, ${city.edgeCount} directed road segments)`);

  if (!args.benchmark) {
    if (args.metric) {
      printCityRouteComparison(city, args.from, args.to, args.metric, `Route Optimization (${args.metric})`);
    } else {
      printCityRouteComparison(city, args.from, args.to, ROUTE_METRICS.DISTANCE, 'Shortest Distance Route');
      printCityRouteComparison(city, args.from, args.to, ROUTE_METRICS.EFFICIENCY, 'Most Efficient Route (Traffic-Weighted Time)');
    }
  }

  for (const suite of benchmarkSuites) {
    printBenchmarkSection(suite);
  }

  console.log('\n=== Negative Edge Weight & Cycle Detection Scenarios ===');
  const safeNeg = negDemo.safeNegativeEdgeComparison;
  console.log(
    `1) Safe Negative Edge (EV Rebate/Subsidy, 15V): Dijkstra -> ${safeNeg.dijkstra.status.toUpperCase()} (${safeNeg.dijkstra.error})`
  );
  console.log(
    `   Bellman-Ford -> ${safeNeg.bellmanFord.status.toUpperCase()} | Cost: ${safeNeg.bellmanFord.distance} | Path: ${safeNeg.bellmanFord.path.join(' -> ')}`
  );

  const negCycle = negDemo.negativeCycleComparison;
  console.log(
    `2) Negative-Weight Cycle (8V): Dijkstra -> ${negCycle.dijkstra.status.toUpperCase()}`
  );
  console.log(
    `   Bellman-Ford -> ${negCycle.bellmanFord.status.toUpperCase()} (${negCycle.bellmanFord.error})`
  );
  console.log('');
}

main();
