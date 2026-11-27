# City Route Optimization System: Dijkstra vs. Bellman-Ford

A zero-dependency route optimization and algorithm benchmarking system built with ES Modules (Node.js + interactive Web Dashboard) that models a city road network as a weighted directed graph and compares **Dijkstra's** and **Bellman-Ford** shortest-path algorithms across varying graph sizes and topologies.

## Architecture

- [`src/graph.js`](src/graph.js): `CityGraph` model (locations as vertices, roads as weighted directed edges supporting physical distance in km, congestion-adjusted travel time in minutes, and custom weights), `MetroGrid City` (12-location, 44-edge city network), and deterministic seeded random graph generator (`sparse` $E \approx 3V$ and `dense` $E \approx 0.25 \cdot V(V-1)$).
- [`src/algorithms/minHeap.js`](src/algorithms/minHeap.js): Binary Min-Heap priority queue for $O(\log V)$ extract-min/insert operations.
- [`src/algorithms/dijkstra.js`](src/algorithms/dijkstra.js): Dijkstra's algorithm ($O((V + E) \log V)$) with early single-target termination, operation counting, and negative-weight validation.
- [`src/algorithms/bellmanFord.js`](src/algorithms/bellmanFord.js): Bellman-Ford algorithm ($O(V \cdot E)$) with configurable early-exit optimization and $V$-th pass negative-weight cycle detection.
- [`src/benchmark.js`](src/benchmark.js): Multi-size, multi-density performance benchmarking and negative-weight / negative-cycle test scenarios.
- [`src/cli.js`](src/cli.js): Terminal runner for city routing comparisons and scaling benchmarks.
- [`src/server.js`](src/server.js) + [`public/`](public/index.html): Interactive Web Dashboard featuring a clickable city road map (simulate road closures), side-by-side route comparison, live SVG scaling charts, and negative-weight diagnostics.
- [`tests/algorithms.test.js`](tests/algorithms.test.js): Automated test suite using `node:test`.

## Usage

### Run CLI Route Optimization & Performance Benchmark
```bash
npm start
```

Optional flags:
- `--from CS --to AH`: Set origin and destination location codes
- `--metric distance|efficiency`: Choose shortest distance (km) or traffic-weighted travel time (min)
- `--density sparse|dense|both`: Select benchmark topology
- `--sizes 10,25,50,100,250,500,1000`: Customize vertex counts
- `--json`: Output structured JSON

### Launch Interactive Web Dashboard
```bash
npm run serve
```
Then open `http://localhost:3000` in your browser.

### Run Automated Tests
```bash
npm test
```
