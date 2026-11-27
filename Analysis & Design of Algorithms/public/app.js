import { createSampleCityGraph, getEdgeWeight, ROUTE_METRICS } from '/src/graph.js';
import { compareAlgorithmsOnGraph, runBenchmarkSuite, runNegativeWeightScenarios } from '/src/benchmark.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const state = {
  baseCity: createSampleCityGraph(),
  origin: 'CS',
  destination: 'AH',
  metric: ROUTE_METRICS.DISTANCE,
  blockedCorridors: new Set(), // undirected corridor key: "A|B"
  lastComparison: null
};

const els = {
  announcer: document.getElementById('live-announcer'),
  cityBadge: document.getElementById('city-stats-badge'),
  originSelect: document.getElementById('origin-select'),
  destinationSelect: document.getElementById('destination-select'),
  swapBtn: document.getElementById('swap-btn'),
  resetRoadsBtn: document.getElementById('reset-roads-btn'),
  blockedList: document.getElementById('blocked-roads-list'),
  mapSvg: document.getElementById('city-map-svg'),
  dijkstraStats: document.getElementById('dijkstra-stats'),
  bellmanStats: document.getElementById('bellman-stats'),
  routeSummaryPill: document.getElementById('route-summary-pill'),
  routePathBanner: document.getElementById('route-path-banner'),
  itineraryTbody: document.getElementById('itinerary-tbody'),
  benchDensity: document.getElementById('bench-density'),
  benchTrials: document.getElementById('bench-trials'),
  benchEarlyExit: document.getElementById('bench-early-exit'),
  runBenchmarkBtn: document.getElementById('run-benchmark-btn'),
  benchStatusPill: document.getElementById('bench-status-pill'),
  benchTbody: document.getElementById('benchmark-tbody'),
  timeChartSvg: document.getElementById('time-chart-svg'),
  relaxChartSvg: document.getElementById('relax-chart-svg'),
  runNegativeDemoBtn: document.getElementById('run-negative-demo-btn'),
  negativeDemoResults: document.getElementById('negative-demo-results')
};

function announce(message) {
  els.announcer.textContent = '';
  requestAnimationFrame(() => {
    els.announcer.textContent = message;
  });
}

function corridorKey(u, v) {
  return u < v ? `${u}|${v}` : `${v}|${u}`;
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function createWorkingGraph() {
  const graph = state.baseCity.clone();
  if (state.blockedCorridors.size === 0) {
    return graph;
  }

  graph.edges = graph.edges.filter((edge) => !state.blockedCorridors.has(corridorKey(edge.from, edge.to)));
  for (const [id, list] of graph.adjacency.entries()) {
    graph.adjacency.set(
      id,
      list.filter((edge) => !state.blockedCorridors.has(corridorKey(edge.from, edge.to)))
    );
  }
  return graph;
}

function initTabs() {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
  const panels = Array.from(document.querySelectorAll('[role="tabpanel"]'));

  function selectTab(targetTab, moveFocus = false) {
    for (const tab of tabs) {
      const isSelected = tab === targetTab;
      tab.setAttribute('aria-selected', String(isSelected));
      tab.tabIndex = isSelected ? 0 : -1;
    }

    for (const panel of panels) {
      const shouldShow = panel.id === targetTab.dataset.panel;
      panel.hidden = !shouldShow;
    }

    if (moveFocus) {
      targetTab.focus();
    }
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (e) => {
      const currentIndex = tabs.indexOf(tab);
      let nextIndex = null;

      if (e.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % tabs.length;
      } else if (e.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else if (e.key === 'Home') {
        nextIndex = 0;
      } else if (e.key === 'End') {
        nextIndex = tabs.length - 1;
      }

      if (nextIndex !== null) {
        e.preventDefault();
        selectTab(tabs[nextIndex], true);
      }
    });
  }
}

function populateLocationSelects() {
  const locations = state.baseCity.getLocations();
  for (const select of [els.originSelect, els.destinationSelect]) {
    select.textContent = '';
    for (const loc of locations) {
      const opt = document.createElement('option');
      opt.value = loc.id;
      opt.textContent = `${loc.id} — ${loc.name}`;
      select.appendChild(opt);
    }
  }
  els.originSelect.value = state.origin;
  els.destinationSelect.value = state.destination;
  els.cityBadge.textContent = `${state.baseCity.vertexCount} Locations · ${state.baseCity.edgeCount} Directed Roads`;
}

function renderBlockedList() {
  els.blockedList.textContent = '';
  const count = state.blockedCorridors.size;
  els.resetRoadsBtn.textContent = `Clear Closures (${count})`;
  els.resetRoadsBtn.disabled = count === 0;

  if (count === 0) {
    const li = document.createElement('li');
    li.textContent = 'All city roads currently open.';
    li.style.fontSize = '0.82rem';
    li.style.color = 'var(--text-muted)';
    els.blockedList.appendChild(li);
    return;
  }

  for (const key of state.blockedCorridors) {
    const [u, v] = key.split('|');
    const road = state.baseCity.edges.find((e) => corridorKey(e.from, e.to) === key);
    const li = document.createElement('li');
    li.className = 'blocked-chip';

    const label = document.createElement('span');
    label.textContent = `${road?.roadName ?? `${u}–${v}`} (${u} ↔ ${v})`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Reopen road ${u} to ${v}`);
    btn.textContent = '×';
    btn.addEventListener('click', () => {
      state.blockedCorridors.delete(key);
      updateRouteOptimization();
      announce(`Reopened ${u} to ${v}`);
    });

    li.append(label, btn);
    els.blockedList.appendChild(li);
  }
}

function renderStatList(container, items) {
  container.textContent = '';
  for (const [label, value] of items) {
    const wrapper = document.createElement('div');
    wrapper.className = 'stat-item';
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    wrapper.append(dt, dd);
    container.appendChild(wrapper);
  }
}

function renderCityMap(comparison) {
  els.mapSvg.textContent = '';
  const title = svgEl('title');
  title.textContent = 'MetroGrid City Road Network Map';
  els.mapSvg.appendChild(title);

  const optimalEdges = new Set();
  const optimalNodes = new Set();
  if (comparison.dijkstra.found) {
    for (const edge of comparison.dijkstra.edges) {
      optimalEdges.add(corridorKey(edge.from, edge.to));
    }
    for (const id of comparison.dijkstra.path) {
      optimalNodes.add(id);
    }
  }

  // Deduplicate bidirectional corridors for clean map rendering
  const renderedCorridors = new Map();
  for (const edge of state.baseCity.edges) {
    const key = corridorKey(edge.from, edge.to);
    if (!renderedCorridors.has(key)) {
      renderedCorridors.set(key, edge);
    }
  }

  const edgesLayer = svgEl('g');
  const labelsLayer = svgEl('g');
  const nodesLayer = svgEl('g');

  for (const [key, edge] of renderedCorridors.entries()) {
    const u = state.baseCity.nodes.get(edge.from);
    const v = state.baseCity.nodes.get(edge.to);
    const isBlocked = state.blockedCorridors.has(key);
    const isOptimal = !isBlocked && optimalEdges.has(key);

    // Choose directional edge along path if optimal, else forward edge for label
    const directedOnPath = comparison.dijkstra.edges.find((e) => corridorKey(e.from, e.to) === key);
    const displayEdge = directedOnPath ?? edge;
    const weightVal = getEdgeWeight(displayEdge, state.metric);
    const unit = state.metric === ROUTE_METRICS.EFFICIENCY ? 'm' : 'km';

    const hitLine = svgEl('line', {
      x1: u.x,
      y1: u.y,
      x2: v.x,
      y2: v.y,
      stroke: 'transparent',
      'stroke-width': 4,
      class: 'road-hit',
      tabindex: '0',
      role: 'button',
      'aria-label': `${isBlocked ? 'Reopen' : 'Close'} ${displayEdge.roadName} between ${u.name} and ${v.name}`
    });

    const visibleLine = svgEl('line', {
      x1: u.x,
      y1: u.y,
      x2: v.x,
      y2: v.y,
      class: `road-line${isOptimal ? ' is-optimal' : ''}${isBlocked ? ' is-blocked' : ''}`
    });

    const toggleRoad = () => {
      if (state.blockedCorridors.has(key)) {
        state.blockedCorridors.delete(key);
        announce(`Reopened ${displayEdge.roadName}`);
      } else {
        state.blockedCorridors.add(key);
        announce(`Closed ${displayEdge.roadName}`);
      }
      updateRouteOptimization();
    };

    hitLine.addEventListener('click', toggleRoad);
    hitLine.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleRoad();
      }
    });

    edgesLayer.append(visibleLine, hitLine);

    const mx = (u.x + v.x) / 2;
    const my = (u.y + v.y) / 2;
    const weightText = svgEl('text', { x: mx, y: my - 0.8, class: 'road-weight-label' });
    weightText.textContent = isBlocked ? 'CLOSED' : `${weightVal.toFixed(1)}${unit}`;
    labelsLayer.appendChild(weightText);
  }

  for (const loc of state.baseCity.getLocations()) {
    const isOrigin = loc.id === state.origin;
    const isDest = loc.id === state.destination;
    const isOnPath = optimalNodes.has(loc.id);

    let circleClass = 'node-circle';
    if (isOrigin) circleClass += ' is-origin';
    else if (isDest) circleClass += ' is-destination';
    else if (isOnPath) circleClass += ' is-on-path';

    const circle = svgEl('circle', {
      cx: loc.x,
      cy: loc.y,
      r: isOrigin || isDest ? 3.5 : 3.0,
      class: circleClass
    });

    circle.addEventListener('click', () => {
      if (loc.id !== state.origin) {
        state.destination = loc.id;
        els.destinationSelect.value = loc.id;
        updateRouteOptimization();
        announce(`Destination set to ${loc.name}`);
      }
    });

    const code = svgEl('text', { x: loc.x, y: loc.y, class: 'node-code' });
    code.textContent = loc.id;

    const name = svgEl('text', { x: loc.x, y: loc.y + 5.2, class: 'node-name-label' });
    name.textContent = loc.name;

    nodesLayer.append(circle, code, name);
  }

  els.mapSvg.append(edgesLayer, labelsLayer, nodesLayer);
}

function renderItinerary(comparison) {
  const { dijkstra: dRes, bellmanFord: bRes } = comparison;
  const unit = state.metric === ROUTE_METRICS.EFFICIENCY ? 'min' : 'km';

  renderStatList(els.dijkstraStats, [
    ['Shortest Cost', dRes.found ? `${dRes.distance.toFixed(2)} ${unit}` : 'Unreachable'],
    ['Execution Time', `${dRes.stats.executionTimeMs.toFixed(4)} ms`],
    ['Edge Relaxations', String(dRes.stats.relaxations)],
    ['Heap Operations', String(dRes.stats.heapOperations)]
  ]);

  renderStatList(els.bellmanStats, [
    ['Shortest Cost', bRes.found ? `${bRes.distance.toFixed(2)} ${unit}` : 'Unreachable'],
    ['Execution Time', `${bRes.stats.executionTimeMs.toFixed(4)} ms`],
    ['Edge Relaxations', String(bRes.stats.relaxations)],
    ['Iterations (Passes)', `${bRes.stats.iterations} / ${state.baseCity.vertexCount - 1}`]
  ]);

  els.itineraryTbody.textContent = '';

  if (!dRes.found) {
    els.routeSummaryPill.textContent = 'No path available';
    els.routePathBanner.textContent = 'No open route connects the selected origin and destination with the current road closures.';
    return;
  }

  const totalDist = dRes.edges.reduce((sum, e) => sum + e.distanceKm, 0);
  const totalTime = dRes.edges.reduce((sum, e) => sum + e.travelTimeMin, 0);
  els.routeSummaryPill.textContent = `${totalDist.toFixed(2)} km · ${totalTime.toFixed(2)} min · Exact Match: ${comparison.distancesMatch ? 'YES' : 'NO'}`;
  els.routePathBanner.textContent = dRes.path
    .map((id) => `${id} (${state.baseCity.nodes.get(id)?.name})`)
    .join(' → ');

  if (dRes.edges.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.textContent = 'Origin and destination are the same location (0 km, 0 min).';
    tr.appendChild(td);
    els.itineraryTbody.appendChild(tr);
    return;
  }

  const labels = ['Leg', 'Road Name', 'Distance', 'Speed / Traffic', 'Est. Time'];
  dRes.edges.forEach((edge) => {
    const tr = document.createElement('tr');

    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = `${edge.from} → ${edge.to}`;

    const cells = [
      edge.roadName,
      `${edge.distanceKm.toFixed(2)} km`,
      `${edge.speedLimitKmh} km/h (×${edge.trafficFactor})`,
      `${edge.travelTimeMin.toFixed(2)} min`
    ];

    tr.appendChild(th);
    cells.forEach((text, i) => {
      const td = document.createElement('td');
      td.dataset.label = labels[i + 1];
      td.textContent = text;
      tr.appendChild(td);
    });
    els.itineraryTbody.appendChild(tr);
  });
}

function updateRouteOptimization() {
  const workingGraph = createWorkingGraph();
  const comparison = compareAlgorithmsOnGraph(workingGraph, state.origin, state.destination, {
    metric: state.metric
  });
  state.lastComparison = comparison;
  renderBlockedList();
  renderCityMap(comparison);
  renderItinerary(comparison);
}

function renderLineChart(svgElement, rows, yKeyD, yKeyBF, unitSuffix) {
  svgElement.textContent = '';
  const width = 560;
  const height = 280;
  const pad = { top: 24, right: 24, bottom: 44, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxY = Math.max(
    1e-6,
    ...rows.map((r) => Math.max(r[yKeyD], r[yKeyBF]))
  ) * 1.12;

  const xFor = (idx) =>
    rows.length <= 1 ? pad.left + plotW / 2 : pad.left + (idx / (rows.length - 1)) * plotW;
  const yFor = (val) => pad.top + plotH - (val / maxY) * plotH;

  // Horizontal grid lines
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const val = (maxY * i) / ticks;
    const y = yFor(val);
    svgElement.appendChild(svgEl('line', { x1: pad.left, y1: y, x2: width - pad.right, y2: y, class: 'chart-gridline' }));
    const label = svgEl('text', { x: pad.left - 8, y: y + 4, 'text-anchor': 'end', class: 'chart-label' });
    label.textContent = val >= 100 ? `${Math.round(val)}${unitSuffix}` : `${val.toFixed(2)}${unitSuffix}`;
    svgElement.appendChild(label);
  }

  // Axes
  svgElement.appendChild(svgEl('line', { x1: pad.left, y1: pad.top, x2: pad.left, y2: pad.top + plotH, class: 'chart-axis' }));
  svgElement.appendChild(svgEl('line', { x1: pad.left, y1: pad.top + plotH, x2: width - pad.right, y2: pad.top + plotH, class: 'chart-axis' }));

  // X-axis labels
  rows.forEach((r, idx) => {
    const x = xFor(idx);
    const label = svgEl('text', { x, y: pad.top + plotH + 18, 'text-anchor': 'middle', class: 'chart-label' });
    label.textContent = `V=${r.vertices}`;
    svgElement.appendChild(label);
  });

  const drawSeries = (key, colorVar) => {
    const points = rows.map((r, idx) => `${xFor(idx)},${yFor(r[key])}`).join(' ');
    svgElement.appendChild(
      svgEl('polyline', {
        fill: 'none',
        stroke: colorVar,
        'stroke-width': 2.5,
        points
      })
    );
    rows.forEach((r, idx) => {
      svgElement.appendChild(
        svgEl('circle', {
          cx: xFor(idx),
          cy: yFor(r[key]),
          r: 4,
          fill: colorVar
        })
      );
    });
  };

  drawSeries(yKeyD, 'var(--dijkstra-color)');
  drawSeries(yKeyBF, 'var(--bellman-color)');

  // Legend
  const legendItems = [
    ['Dijkstra', 'var(--dijkstra-color)', pad.left + 10],
    ['Bellman-Ford', 'var(--bellman-color)', pad.left + 100]
  ];
  for (const [name, color, lx] of legendItems) {
    svgElement.appendChild(svgEl('rect', { x: lx, y: 6, width: 12, height: 4, rx: 2, fill: color }));
    const txt = svgEl('text', { x: lx + 17, y: 12, class: 'chart-label' });
    txt.textContent = name;
    svgElement.appendChild(txt);
  }
}

function executeBenchmarkUI() {
  const density = els.benchDensity.value;
  const trials = Number(els.benchTrials.value) || 3;
  const bellmanEarlyExit = els.benchEarlyExit.checked;
  const sizes = density === 'dense' ? [10, 25, 50, 100, 200, 300] : [10, 25, 50, 100, 250, 500, 1000];

  els.benchStatusPill.textContent = 'Running...';
  const suite = runBenchmarkSuite({ sizes, density, trials, bellmanEarlyExit });
  els.benchStatusPill.textContent = `${density.toUpperCase()} · ${trials} trials · ${bellmanEarlyExit ? 'Early-exit ON' : 'Full V-1 passes'}`;

  renderLineChart(els.timeChartSvg, suite.results, 'dijkstraTimeMs', 'bellmanFordTimeMs', 'ms');
  renderLineChart(els.relaxChartSvg, suite.results, 'dijkstraRelaxations', 'bellmanFordRelaxations', '');

  els.benchTbody.textContent = '';
  const colLabels = [
    'Vertices (V)',
    'Edges (E)',
    'Dijkstra Time',
    'Bellman-Ford Time',
    'Dijkstra Relaxations',
    'Bellman-Ford Relaxations',
    'BF Passes',
    'BF / Dijkstra Ratio',
    'Match'
  ];

  for (const r of suite.results) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = String(r.vertices);
    tr.appendChild(th);

    const cells = [
      String(r.edges),
      `${r.dijkstraTimeMs.toFixed(4)} ms`,
      `${r.bellmanFordTimeMs.toFixed(4)} ms`,
      String(r.dijkstraRelaxations),
      String(r.bellmanFordRelaxations),
      String(r.bellmanFordIterations),
      r.speedup !== null ? `${r.speedup}x` : 'N/A',
      r.allMatched ? 'PASS' : 'MISMATCH'
    ];

    cells.forEach((val, i) => {
      const td = document.createElement('td');
      td.dataset.label = colLabels[i + 1];
      td.textContent = val;
      tr.appendChild(td);
    });
    els.benchTbody.appendChild(tr);
  }

  announce(`Benchmark finished for ${density} graphs up to ${sizes[sizes.length - 1]} vertices.`);
}

function renderNegativeDemoUI() {
  const { safeNegativeEdgeComparison, negativeCycleComparison } = runNegativeWeightScenarios();
  els.negativeDemoResults.textContent = '';

  const buildScenarioCard = (title, description, cmp) => {
    const box = document.createElement('article');
    box.className = 'scenario-box';

    const h3 = document.createElement('h3');
    h3.textContent = title;

    const p = document.createElement('p');
    p.className = 'prose';
    p.textContent = description;

    const dLine = document.createElement('p');
    const dPill = document.createElement('span');
    dPill.className = `status-pill ${cmp.dijkstra.status === 'ok' ? 'status-ok' : 'status-error'}`;
    dPill.textContent = `Dijkstra: ${cmp.dijkstra.status.toUpperCase()}`;
    dLine.append(dPill, document.createTextNode(` ${cmp.dijkstra.error ?? ''}`));

    const bLine = document.createElement('p');
    const bPill = document.createElement('span');
    bPill.className = `status-pill ${
      cmp.bellmanFord.status === 'ok' ? 'status-ok' : cmp.bellmanFord.status === 'negative_cycle' ? 'status-warn' : 'status-error'
    }`;
    bPill.textContent = `Bellman-Ford: ${cmp.bellmanFord.status.toUpperCase()}`;
    const bDetail =
      cmp.bellmanFord.status === 'ok'
        ? ` Cost: ${cmp.bellmanFord.distance} | Path: ${cmp.bellmanFord.path.join(' → ')}`
        : ` ${cmp.bellmanFord.error}`;
    bLine.append(bPill, document.createTextNode(bDetail));

    box.append(h3, p, dLine, bLine);
    return box;
  };

  els.negativeDemoResults.append(
    buildScenarioCard(
      'Scenario 1: Safe Negative Edge Weights (EV Rebates)',
      '15-vertex city graph with negative edge weights (no negative cycles). Bellman-Ford finds the valid optimal route.',
      safeNegativeEdgeComparison
    ),
    buildScenarioCard(
      'Scenario 2: Reachable Negative-Weight Cycle',
      '8-vertex graph containing a negative-weight loop reachable from V0. Bellman-Ford detects the cycle on its V-th pass.',
      negativeCycleComparison
    )
  );
}

function wireEvents() {
  els.originSelect.addEventListener('change', (e) => {
    state.origin = e.target.value;
    updateRouteOptimization();
  });

  els.destinationSelect.addEventListener('change', (e) => {
    state.destination = e.target.value;
    updateRouteOptimization();
  });

  for (const radio of document.querySelectorAll('input[name="route-metric"]')) {
    radio.addEventListener('change', (e) => {
      if (e.target.checked) {
        state.metric = e.target.value;
        updateRouteOptimization();
      }
    });
  }

  els.swapBtn.addEventListener('click', () => {
    const tmp = state.origin;
    state.origin = state.destination;
    state.destination = tmp;
    els.originSelect.value = state.origin;
    els.destinationSelect.value = state.destination;
    updateRouteOptimization();
    announce('Swapped origin and destination');
  });

  els.resetRoadsBtn.addEventListener('click', () => {
    state.blockedCorridors.clear();
    updateRouteOptimization();
    announce('Cleared all road closures');
  });

  els.runBenchmarkBtn.addEventListener('click', executeBenchmarkUI);
  els.runNegativeDemoBtn.addEventListener('click', renderNegativeDemoUI);
}

initTabs();
populateLocationSelects();
wireEvents();
updateRouteOptimization();
executeBenchmarkUI();
renderNegativeDemoUI();
