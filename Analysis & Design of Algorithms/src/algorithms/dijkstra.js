import { MinHeap } from './minHeap.js';
import { getEdgeWeight, reconstructPath, ROUTE_METRICS } from '../graph.js';

/**
 * Dijkstra's Shortest-Path Algorithm using a Binary Min-Heap.
 * Time Complexity:  O((V + E) log V)
 * Space Complexity: O(V + E)
 *
 * Note: Requires non-negative edge weights. If any negative edge weight is
 * encountered under the selected metric, returns status: 'error'.
 */
export function dijkstra(graph, sourceId, targetId = null, options = {}) {
  const { metric = ROUTE_METRICS.DISTANCE } = options;

  if (!graph.nodes.has(sourceId)) {
    throw new Error(`Source location "${sourceId}" does not exist in graph`);
  }
  if (targetId !== null && !graph.nodes.has(targetId)) {
    throw new Error(`Target location "${targetId}" does not exist in graph`);
  }

  const startTime = performance.now();

  // Validate non-negative weights upfront so greedy invariant holds
  for (const edge of graph.edges) {
    const w = getEdgeWeight(edge, metric);
    if (w < 0) {
      return {
        algorithm: 'Dijkstra',
        status: 'error',
        error: `Negative edge weight (${w}) on road ${edge.from} -> ${edge.to}. Dijkstra requires non-negative weights.`,
        metric,
        sourceId,
        targetId,
        found: false,
        distance: Infinity,
        path: [],
        edges: [],
        distances: new Map(),
        visitedOrder: [],
        stats: {
          executionTimeMs: Number((performance.now() - startTime).toFixed(4)),
          relaxations: 0,
          successfulRelaxations: 0,
          heapOperations: 0,
          settledVertices: 0
        }
      };
    }
  }

  const distances = new Map();
  const previous = new Map();
  const edgeUsed = new Map();
  const settled = new Set();
  const visitedOrder = [];

  for (const id of graph.nodes.keys()) {
    distances.set(id, Infinity);
    previous.set(id, null);
  }
  distances.set(sourceId, 0);

  const heap = new MinHeap();
  heap.push({ node: sourceId, distance: 0 });

  let relaxations = 0;
  let successfulRelaxations = 0;
  let heapOperations = 1;

  while (!heap.isEmpty()) {
    const current = heap.pop();
    heapOperations++;

    const u = current.node;
    if (settled.has(u)) {
      continue; // Stale heap entry (lazy deletion)
    }

    settled.add(u);
    visitedOrder.push(u);

    // Early exit when single-pair target is settled
    if (targetId !== null && u === targetId) {
      break;
    }

    const currentDist = distances.get(u);
    if (currentDist === Infinity) {
      break;
    }

    const neighbors = graph.getNeighbors(u);
    for (let i = 0; i < neighbors.length; i++) {
      const edge = neighbors[i];
      const v = edge.to;
      if (settled.has(v)) {
        continue;
      }

      const weight = getEdgeWeight(edge, metric);
      relaxations++;

      const candidateDist = currentDist + weight;
      if (candidateDist < distances.get(v)) {
        distances.set(v, candidateDist);
        previous.set(v, u);
        edgeUsed.set(v, edge);
        heap.push({ node: v, distance: candidateDist });
        heapOperations++;
        successfulRelaxations++;
      }
    }
  }

  const executionTimeMs = Number((performance.now() - startTime).toFixed(4));
  const targetDistance = targetId !== null ? distances.get(targetId) : null;
  const { path, edges } =
    targetId !== null ? reconstructPath(previous, edgeUsed, sourceId, targetId) : { path: [], edges: [] };

  return {
    algorithm: 'Dijkstra',
    status: 'ok',
    metric,
    sourceId,
    targetId,
    found: targetId !== null ? Number.isFinite(targetDistance) : true,
    distance: targetId !== null ? Number(targetDistance.toFixed(4)) : null,
    path,
    edges,
    distances,
    visitedOrder,
    stats: {
      executionTimeMs,
      relaxations,
      successfulRelaxations,
      heapOperations,
      settledVertices: settled.size
    }
  };
}
