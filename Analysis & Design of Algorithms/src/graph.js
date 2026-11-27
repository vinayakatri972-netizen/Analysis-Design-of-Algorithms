/**
 * City road network graph representation.
 * Vertices represent city locations and weighted directed edges represent roads.
 */

export const ROUTE_METRICS = {
  DISTANCE: 'distance',
  EFFICIENCY: 'efficiency',
  CUSTOM: 'custom'
};

/**
 * Computes the effective edge weight for a given optimization metric.
 * - distance: physical road length in km
 * - efficiency: congestion-adjusted travel time in minutes (distance / speed * 60 * trafficFactor)
 * - custom: explicit override weight (supports negative weights for Bellman-Ford demos)
 */
export function getEdgeWeight(edge, metric = ROUTE_METRICS.DISTANCE) {
  if (metric === ROUTE_METRICS.CUSTOM) {
    return edge.customWeight ?? edge.distanceKm;
  }
  if (metric === ROUTE_METRICS.EFFICIENCY) {
    return edge.travelTimeMin;
  }
  return edge.distanceKm;
}

/**
 * Reconstructs the vertex path and road segments from a predecessor map.
 */
export function reconstructPath(previous, edgeUsed, sourceId, targetId) {
  if (sourceId === targetId) {
    return { path: [sourceId], edges: [] };
  }
  if (!previous.has(targetId) || previous.get(targetId) === null) {
    return { path: [], edges: [] };
  }

  const path = [];
  const edges = [];
  let current = targetId;

  const visitedGuard = new Set();
  while (current !== null && current !== undefined) {
    if (visitedGuard.has(current)) {
      return { path: [], edges: [] };
    }
    visitedGuard.add(current);
    path.push(current);

    if (current === sourceId) {
      break;
    }

    const usedEdge = edgeUsed.get(current);
    if (usedEdge) {
      edges.push(usedEdge);
    }
    current = previous.get(current);
  }

  path.reverse();
  edges.reverse();

  if (path[0] !== sourceId) {
    return { path: [], edges: [] };
  }

  return { path, edges };
}

export class CityGraph {
  constructor(name = 'City Road Network') {
    this.name = name;
    this.nodes = new Map(); // id -> { id, name, x, y, zone }
    this.adjacency = new Map(); // id -> Array<Edge>
    this.edges = []; // flat edge list for O(V*E) Bellman-Ford passes
  }

  get vertexCount() {
    return this.nodes.size;
  }

  get edgeCount() {
    return this.edges.length;
  }

  /**
   * Adds a city location (vertex) to the graph.
   */
  addLocation(id, { name = id, x = 0, y = 0, zone = 'urban' } = {}) {
    if (!this.nodes.has(id)) {
      this.adjacency.set(id, []);
    }
    this.nodes.set(id, { id, name, x, y, zone });
    return this;
  }

  /**
   * Adds a road segment (weighted edge) between two existing locations.
   * By default, roads are bidirectional (adds two directed edges).
   */
  addRoad(from, to, options = {}, bidirectional = true) {
    if (!this.nodes.has(from) || !this.nodes.has(to)) {
      throw new Error(`Both locations must exist before adding a road: "${from}" -> "${to}"`);
    }

    const {
      distanceKm = 1,
      speedLimitKmh = 45,
      trafficFactor = 1.0,
      roadName = `${from} - ${to}`,
      customWeight = null,
      reverseTrafficFactor = trafficFactor
    } = options;

    const addDirected = (u, v, tf, label) => {
      const travelTimeMin = Number(((distanceKm / speedLimitKmh) * 60 * tf).toFixed(4));
      const edge = {
        id: `${u}->${v}#${this.edges.length}`,
        from: u,
        to: v,
        distanceKm,
        speedLimitKmh,
        trafficFactor: tf,
        travelTimeMin,
        customWeight,
        roadName: label
      };
      this.adjacency.get(u).push(edge);
      this.edges.push(edge);
      return edge;
    };

    const forwardEdge = addDirected(from, to, trafficFactor, roadName);
    if (bidirectional) {
      addDirected(to, from, reverseTrafficFactor, roadName);
    }
    return forwardEdge;
  }

  /** Returns all outgoing road edges from a location. */
  getNeighbors(id) {
    return this.adjacency.get(id) ?? [];
  }

  /** Returns all locations as an array. */
  getLocations() {
    return Array.from(this.nodes.values());
  }

  /** Returns true if any edge has a negative weight under the selected metric. */
  hasNegativeEdge(metric = ROUTE_METRICS.DISTANCE) {
    return this.edges.some((edge) => getEdgeWeight(edge, metric) < 0);
  }

  /** Creates a deep copy of the graph (useful for simulating road closures). */
  clone() {
    const copy = new CityGraph(this.name);
    for (const loc of this.nodes.values()) {
      copy.addLocation(loc.id, { ...loc });
    }
    for (const edge of this.edges) {
      copy.addRoad(
        edge.from,
        edge.to,
        {
          distanceKm: edge.distanceKm,
          speedLimitKmh: edge.speedLimitKmh,
          trafficFactor: edge.trafficFactor,
          roadName: edge.roadName,
          customWeight: edge.customWeight
        },
        false
      );
    }
    return copy;
  }
}

/**
 * Deterministic seeded PRNG (Mulberry32) for reproducible benchmarks and tests.
 */
export function createSeededRng(seed = 42) {
  let state = seed >>> 0;
  return function nextRandom() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a connected random city road network of a given vertex count and topology.
 * - 'sparse': E ≈ 3 * V (realistic urban road network)
 * - 'dense':  E ≈ min(V * (V - 1), round(0.25 * V * (V - 1)))
 */
export function generateRandomCityGraph(
  vertexCount,
  {
    density = 'sparse',
    seed = 1337,
    allowNegativeEdges = false,
    includeNegativeCycle = false
  } = {}
) {
  if (vertexCount < 2) {
    throw new Error('Graph must contain at least 2 vertices');
  }

  const rng = createSeededRng(seed);
  const graph = new CityGraph(`Synthetic City (${vertexCount}V, ${density})`);

  // Lay vertices out on a 2D city grid with slight jitter for spatial plausibility
  const gridSide = Math.ceil(Math.sqrt(vertexCount));
  for (let i = 0; i < vertexCount; i++) {
    const gx = i % gridSide;
    const gy = Math.floor(i / gridSide);
    const x = Number(((gx + 0.15 + rng() * 0.7) * 4).toFixed(2));
    const y = Number(((gy + 0.15 + rng() * 0.7) * 4).toFixed(2));
    graph.addLocation(`V${i}`, { name: `Junction ${i}`, x, y, zone: 'generated' });
  }

  const existingPairs = new Set();
  const addUniqueDirected = (u, v, opts) => {
    const key = `${u}->${v}`;
    if (u === v || existingPairs.has(key)) {
      return false;
    }
    existingPairs.add(key);
    graph.addRoad(u, v, opts, false);
    return true;
  };

  // 1. Build a connected bidirectional backbone spanning tree from V0
  for (let i = 1; i < vertexCount; i++) {
    const parent = Math.floor(rng() * i);
    const distanceKm = Number((1 + rng() * 8).toFixed(2));
    const speedLimitKmh = 30 + Math.floor(rng() * 5) * 10; // 30..70 km/h
    const trafficFactor = Number((1.0 + rng() * 0.8).toFixed(2));

    addUniqueDirected(`V${parent}`, `V${i}`, {
      distanceKm,
      speedLimitKmh,
      trafficFactor,
      roadName: `Ave ${parent}-${i}`
    });
    addUniqueDirected(`V${i}`, `V${parent}`, {
      distanceKm,
      speedLimitKmh,
      trafficFactor: Number((1.0 + rng() * 0.8).toFixed(2)),
      roadName: `Ave ${parent}-${i}`
    });
  }

  // 2. Determine target directed edge count
  const maxDirectedEdges = vertexCount * (vertexCount - 1);
  let targetEdges;
  if (density === 'dense') {
    targetEdges = Math.min(maxDirectedEdges, Math.max(vertexCount * 4, Math.round(0.25 * maxDirectedEdges)));
  } else {
    targetEdges = Math.min(maxDirectedEdges, vertexCount * 3);
  }

  // 3. Add extra road connections until target density is reached
  let attempts = 0;
  const maxAttempts = targetEdges * 10;
  while (graph.edgeCount < targetEdges && attempts < maxAttempts) {
    attempts++;
    const uIdx = Math.floor(rng() * vertexCount);
    const vIdx = Math.floor(rng() * vertexCount);
    if (uIdx === vIdx) continue;

    const u = `V${uIdx}`;
    const v = `V${vIdx}`;
    const distanceKm = Number((0.8 + rng() * 12).toFixed(2));
    const speedLimitKmh = 25 + Math.floor(rng() * 6) * 10;
    const trafficFactor = Number((0.9 + rng() * 1.4).toFixed(2));

    addUniqueDirected(u, v, {
      distanceKm,
      speedLimitKmh,
      trafficFactor,
      customWeight: distanceKm,
      roadName: `St ${uIdx}-${vIdx}`
    });
  }

  if (allowNegativeEdges && !includeNegativeCycle) {
    // Apply a Johnson-style vertex potential to introduce negative edges
    // while mathematically guaranteeing zero negative-weight cycles.
    const potentials = Array.from({ length: vertexCount }, (_, i) => (i === 0 ? 0 : Number((rng() * 8).toFixed(2))));
    for (const edge of graph.edges) {
      const uIdx = Number(edge.from.slice(1));
      const vIdx = Number(edge.to.slice(1));
      edge.customWeight = Number((edge.distanceKm + potentials[uIdx] - potentials[vIdx]).toFixed(2));
    }
  }

  if (includeNegativeCycle && vertexCount >= 3) {
    // Inject or update a negative-weight cycle reachable from V0
    const ensureEdgeWeight = (u, v, customWeight, roadName) => {
      const existing = graph.getNeighbors(u).find((e) => e.to === v);
      if (existing) {
        existing.customWeight = customWeight;
        existing.roadName = roadName;
      } else {
        graph.addRoad(u, v, { distanceKm: 2, customWeight, roadName }, false);
      }
    };

    ensureEdgeWeight('V0', 'V1', 2, 'Cycle Entry');
    ensureEdgeWeight('V1', 'V2', -5, 'Toll Rebate Loop');
    ensureEdgeWeight('V2', 'V1', 1, 'Loop Return');
  }

  return graph;
}

/**
 * Builds a realistic 12-location Metro City road network.
 * Designed so shortest distance and fastest congestion-adjusted efficiency route
 * can diverge on congested downtown corridors vs expressways.
 */
export function createSampleCityGraph() {
  const city = new CityGraph('MetroGrid City');

  const locations = [
    ['CS', { name: 'Central Station', x: 18, y: 52, zone: 'transit' }],
    ['DT', { name: 'Downtown Plaza', x: 42, y: 48, zone: 'commercial' }],
    ['OT', { name: 'Old Town', x: 32, y: 24, zone: 'historic' }],
    ['RP', { name: 'Riverside Park', x: 20, y: 78, zone: 'recreation' }],
    ['UC', { name: 'University Campus', x: 56, y: 20, zone: 'education' }],
    ['GH', { name: 'General Hospital', x: 52, y: 74, zone: 'medical' }],
    ['TP', { name: 'Tech Park', x: 78, y: 26, zone: 'tech' }],
    ['SD', { name: 'Shopping District', x: 64, y: 50, zone: 'commercial' }],
    ['HP', { name: 'Harbor Port', x: 12, y: 18, zone: 'industrial' }],
    ['IZ', { name: 'Industrial Zone', x: 82, y: 78, zone: 'industrial' }],
    ['SA', { name: 'Stadium Arena', x: 40, y: 88, zone: 'venue' }],
    ['AH', { name: 'Airport Hub', x: 92, y: 46, zone: 'transit' }]
  ];

  for (const [id, meta] of locations) {
    city.addLocation(id, meta);
  }

  // Direct inner-city roads (short distance, heavier traffic) vs ring expressways (longer distance, fast speed)
  const roads = [
    ['CS', 'DT', { distanceKm: 2.4, speedLimitKmh: 35, trafficFactor: 2.3, reverseTrafficFactor: 1.9, roadName: 'Main St (Congested)' }],
    ['CS', 'OT', { distanceKm: 3.1, speedLimitKmh: 40, trafficFactor: 1.3, roadName: 'Heritage Blvd' }],
    ['CS', 'RP', { distanceKm: 2.8, speedLimitKmh: 45, trafficFactor: 1.1, roadName: 'Riverfront Dr' }],
    ['CS', 'HP', { distanceKm: 3.9, speedLimitKmh: 55, trafficFactor: 1.15, roadName: 'Dockside Hwy' }],
    ['HP', 'OT', { distanceKm: 2.5, speedLimitKmh: 45, trafficFactor: 1.15, roadName: 'Harbor Gate Rd' }],
    ['OT', 'UC', { distanceKm: 2.9, speedLimitKmh: 50, trafficFactor: 1.1, roadName: 'Scholar Way' }],
    ['OT', 'DT', { distanceKm: 2.6, speedLimitKmh: 35, trafficFactor: 1.85, roadName: 'Market Lane' }],
    ['DT', 'SD', { distanceKm: 2.2, speedLimitKmh: 35, trafficFactor: 2.4, reverseTrafficFactor: 2.0, roadName: 'Commerce Ave' }],
    ['DT', 'GH', { distanceKm: 2.9, speedLimitKmh: 40, trafficFactor: 1.65, roadName: 'Civic Pkwy' }],
    ['DT', 'UC', { distanceKm: 3.4, speedLimitKmh: 45, trafficFactor: 1.45, roadName: 'Midtown Link' }],
    ['RP', 'SA', { distanceKm: 2.6, speedLimitKmh: 50, trafficFactor: 1.05, roadName: 'Parkside Rd' }],
    ['RP', 'GH', { distanceKm: 3.5, speedLimitKmh: 50, trafficFactor: 1.15, roadName: 'South Meadow Ave' }],
    ['SA', 'GH', { distanceKm: 2.1, speedLimitKmh: 45, trafficFactor: 1.25, roadName: 'Stadium Pkwy' }],
    ['SA', 'IZ', { distanceKm: 5.2, speedLimitKmh: 75, trafficFactor: 1.0, roadName: 'South Beltway' }],
    ['GH', 'SD', { distanceKm: 2.7, speedLimitKmh: 45, trafficFactor: 1.4, roadName: 'Care Corridor' }],
    ['GH', 'IZ', { distanceKm: 3.8, speedLimitKmh: 60, trafficFactor: 1.15, roadName: 'Freight Expressway' }],
    ['UC', 'TP', { distanceKm: 2.7, speedLimitKmh: 65, trafficFactor: 1.05, roadName: 'Innovation Ring' }],
    ['UC', 'SD', { distanceKm: 3.3, speedLimitKmh: 45, trafficFactor: 1.35, roadName: 'College St' }],
    ['SD', 'TP', { distanceKm: 3.1, speedLimitKmh: 55, trafficFactor: 1.2, roadName: 'Silicon Blvd' }],
    ['SD', 'AH', { distanceKm: 3.4, speedLimitKmh: 60, trafficFactor: 1.3, roadName: 'Terminal Approach' }],
    ['TP', 'AH', { distanceKm: 2.8, speedLimitKmh: 80, trafficFactor: 1.0, roadName: 'Skyway Express' }],
    ['IZ', 'AH', { distanceKm: 3.6, speedLimitKmh: 75, trafficFactor: 1.05, roadName: 'Cargo Bypass' }]
  ];

  for (const [u, v, opts] of roads) {
    city.addRoad(u, v, opts, true);
  }

  return city;
}
