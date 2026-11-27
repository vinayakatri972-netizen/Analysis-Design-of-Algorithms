import { getEdgeWeight, reconstructPath, ROUTE_METRICS } from '../graph.js';

/**
 * Bellman-Ford Shortest-Path Algorithm.
 * Time Complexity:  O(V * E) worst-case (faster in practice with early exit)
 * Space Complexity: O(V)
 *
 * Supports negative edge weights and detects negative-weight cycles reachable
 * from the source location.
 */
export function bellmanFord(graph, sourceId, targetId = null, options = {}) {
  const { metric = ROUTE_METRICS.DISTANCE, earlyExit = true } = options;

  if (!graph.nodes.has(sourceId)) {
    throw new Error(`Source location "${sourceId}" does not exist in graph`);
  }
  if (targetId !== null && !graph.nodes.has(targetId)) {
    throw new Error(`Target location "${targetId}" does not exist in graph`);
  }

  const startTime = performance.now();

  const distances = new Map();
  const previous = new Map();
  const edgeUsed = new Map();

  for (const id of graph.nodes.keys()) {
    distances.set(id, Infinity);
    previous.set(id, null);
  }
  distances.set(sourceId, 0);

  const vertexCount = graph.vertexCount;
  const edges = graph.edges;
  const edgeCount = edges.length;

  // Pre-compute effective weights once so metric lookup doesn't distort O(V*E) timing
  const weights = new Float64Array(edgeCount);
  for (let i = 0; i < edgeCount; i++) {
    weights[i] = getEdgeWeight(edges[i], metric);
  }

  let relaxations = 0;
  let successfulRelaxations = 0;
  let iterations = 0;
  let convergedEarly = false;

  for (let pass = 0; pass < vertexCount - 1; pass++) {
    iterations++;
    let updatedInPass = false;

    for (let i = 0; i < edgeCount; i++) {
      const edge = edges[i];
      const distU = distances.get(edge.from);
      if (distU === Infinity) {
        continue;
      }

      relaxations++;
      const candidate = distU + weights[i];
      if (candidate < distances.get(edge.to)) {
        distances.set(edge.to, candidate);
        previous.set(edge.to, edge.from);
        edgeUsed.set(edge.to, edge);
        successfulRelaxations++;
        updatedInPass = true;
      }
    }

    if (earlyExit && !updatedInPass) {
      convergedEarly = true;
      break;
    }
  }

  // V-th pass: check for reachable negative-weight cycles
  let hasNegativeCycle = false;
  const negativeCycleVertices = new Set();

  if (!convergedEarly) {
    for (let i = 0; i < edgeCount; i++) {
      const edge = edges[i];
      const distU = distances.get(edge.from);
      if (distU === Infinity) {
        continue;
      }

      relaxations++;
      if (distU + weights[i] < distances.get(edge.to)) {
        hasNegativeCycle = true;
        negativeCycleVertices.add(edge.to);
      }
    }
  }

  const executionTimeMs = Number((performance.now() - startTime).toFixed(4));

  if (hasNegativeCycle) {
    return {
      algorithm: 'Bellman-Ford',
      status: 'negative_cycle',
      error: 'Negative-weight cycle detected reachable from source; shortest path is undefined.',
      metric,
      sourceId,
      targetId,
      found: false,
      hasNegativeCycle: true,
      negativeCycleVertices: Array.from(negativeCycleVertices),
      distance: -Infinity,
      path: [],
      edges: [],
      distances,
      stats: {
        executionTimeMs,
        iterations,
        relaxations,
        successfulRelaxations,
        convergedEarly
      }
    };
  }

  const targetDistance = targetId !== null ? distances.get(targetId) : null;
  const { path, edges: routeEdges } =
    targetId !== null ? reconstructPath(previous, edgeUsed, sourceId, targetId) : { path: [], edges: [] };

  return {
    algorithm: 'Bellman-Ford',
    status: 'ok',
    metric,
    sourceId,
    targetId,
    found: targetId !== null ? Number.isFinite(targetDistance) : true,
    hasNegativeCycle: false,
    negativeCycleVertices: [],
    distance: targetId !== null ? Number(targetDistance.toFixed(4)) : null,
    path,
    edges: routeEdges,
    distances,
    stats: {
      executionTimeMs,
      iterations,
      relaxations,
      successfulRelaxations,
      convergedEarly
    }
  };
}
