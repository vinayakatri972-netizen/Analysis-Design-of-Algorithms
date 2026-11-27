import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSampleCityGraph, ROUTE_METRICS } from './graph.js';
import { compareAlgorithmsOnGraph, runBenchmarkSuite, runNegativeWeightScenarios } from './benchmark.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function serializeGraph(graph) {
  return {
    name: graph.name,
    vertexCount: graph.vertexCount,
    edgeCount: graph.edgeCount,
    locations: graph.getLocations(),
    roads: graph.edges
  };
}

async function serveStaticFile(res, baseDir, relPath) {
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(baseDir, safePath);
  if (!fullPath.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

export function createAppServer() {
  const baseCity = createSampleCityGraph();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname;

    if (pathname === '/api/city' && req.method === 'GET') {
      sendJson(res, 200, serializeGraph(baseCity));
      return;
    }

    if (pathname === '/api/route' && req.method === 'GET') {
      const from = url.searchParams.get('from') ?? 'CS';
      const to = url.searchParams.get('to') ?? 'AH';
      const metric = url.searchParams.get('metric') ?? ROUTE_METRICS.DISTANCE;
      const blockedParam = url.searchParams.get('blocked') ?? '';
      const blockedIds = new Set(blockedParam.split(',').map((s) => s.trim()).filter(Boolean));

      const workingGraph = baseCity.clone();
      if (blockedIds.size > 0) {
        workingGraph.edges = workingGraph.edges.filter((e) => !blockedIds.has(e.id));
        for (const [nodeId, list] of workingGraph.adjacency.entries()) {
          workingGraph.adjacency.set(
            nodeId,
            list.filter((e) => !blockedIds.has(e.id))
          );
        }
      }

      try {
        const result = compareAlgorithmsOnGraph(workingGraph, from, to, { metric });
        sendJson(res, 200, {
          ...result,
          dijkstra: { ...result.dijkstra, distances: Object.fromEntries(result.dijkstra.distances) },
          bellmanFord: { ...result.bellmanFord, distances: Object.fromEntries(result.bellmanFord.distances) }
        });
      } catch (err) {
        sendJson(res, 400, { error: err.message });
      }
      return;
    }

    if (pathname === '/api/benchmark' && req.method === 'GET') {
      const density = url.searchParams.get('density') === 'dense' ? 'dense' : 'sparse';
      const trials = Math.min(10, Math.max(1, Number(url.searchParams.get('trials')) || 3));
      const defaultSizes = density === 'dense' ? [10, 25, 50, 100, 200, 350] : [10, 25, 50, 100, 250, 500, 1000];
      const sizesParam = url.searchParams.get('sizes');
      const sizes = sizesParam
        ? sizesParam
            .split(',')
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 2 && n <= 1500)
        : defaultSizes;

      const suite = runBenchmarkSuite({ sizes, density, trials });
      const negDemo = runNegativeWeightScenarios();
      sendJson(res, 200, { suite, negDemo });
      return;
    }

    if (pathname.startsWith('/src/')) {
      await serveStaticFile(res, SRC_DIR, pathname.slice('/src/'.length));
      return;
    }

    const filePath = pathname === '/' ? 'index.html' : pathname.slice(1);
    await serveStaticFile(res, PUBLIC_DIR, filePath);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const server = createAppServer();
  server.listen(port, () => {
    console.log(`City Route Optimizer Web Dashboard running at http://localhost:${port}`);
  });
}
