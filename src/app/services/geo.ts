import type {Feature, FeatureCollection, GeoJSON, Geometry, LineString, Position} from 'geojson';

export interface Line {
  coords: Position[];
  count: number;
  trip: string | null;
  start?: number;
  end?: number;
}

export interface RouteStats {
  trackKm: number;
  riddenKm: number;
  trips: number;
}

export interface SegmentProps {
  count: number;
  trip: string | null;
}

export interface Segmented {
  geojson: FeatureCollection<LineString, SegmentProps>;
  maxCount: number;
  stats: RouteStats;
}

function featureCount(feature: Feature): number {
  const n = Number(feature.properties?.['count']);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function extractLines(geojson: GeoJSON | null | undefined, out: Line[] = [], count = 1, trip: string | null = null): Line[] {
  if (!geojson) return out;
  switch (geojson.type) {
    case 'FeatureCollection':
      geojson.features.forEach(f => extractLines(f, out, count, trip));
      break;
    case 'Feature':
      extractLines(geojson.geometry, out, featureCount(geojson), geojson.properties?.['trip'] ?? null);
      break;
    case 'GeometryCollection':
      geojson.geometries.forEach(g => extractLines(g, out, count, trip));
      break;
    case 'LineString':
      out.push({coords: geojson.coordinates, count, trip});
      break;
    case 'MultiLineString':
      geojson.coordinates.forEach(c => out.push({coords: c, count, trip}));
      break;
  }
  return out;
}

export function countTrips(geojson: GeoJSON | null | undefined): number {
  if (!geojson) return 0;
  switch (geojson.type) {
    case 'FeatureCollection':
      return geojson.features.reduce((s, f) => s + countTrips(f), 0);
    case 'Feature':
      return featureCount(geojson);
    case 'GeometryCollection':
      return geojson.geometries.reduce((s, g) => s + countTrips(g), 0);
    case 'LineString':
      return 1;
    case 'MultiLineString':
      return geojson.coordinates.length;
    default:
      return 0;
  }
}

export function geojsonBounds(geojson: GeoJSON): [[number, number], [number, number]] | null {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const extend = (coord: unknown): void => {
    const c = coord as number[] | unknown[];
    if (typeof c[0] === 'number' && typeof c[1] === 'number') {
      const lng = c[0] as number, lat = c[1] as number;
      if (lng < w) w = lng;
      if (lng > e) e = lng;
      if (lat < s) s = lat;
      if (lat > n) n = lat;
    } else {
      for (const sub of c) extend(sub);
    }
  };
  const geoms = (g: Geometry | null | undefined): void => {
    if (!g) return;
    if (g.type === 'GeometryCollection') g.geometries.forEach(geoms);
    else extend(g.coordinates);
  };
  if (geojson.type === 'FeatureCollection') geojson.features.forEach(f => geoms(f.geometry));
  else if (geojson.type === 'Feature') geoms(geojson.geometry);
  else geoms(geojson);
  return w <= e ? [[w, s], [e, n]] : null;
}

const KM_PER_DEG = 6371 * Math.PI / 180;
const RAD = Math.PI / 180;
const SNAP_TOL_M = 6;
const SNAP_TOL_DEG2 = (SNAP_TOL_M / 1000 / KM_PER_DEG) ** 2;
const CELLS_PER_DEG = 1.4e4;
const CELL_ROW = 4194304;
const NODE_ROW = 67108864;
const NEIGHBORS = [0, 0, -1, -1, -1, 0, -1, 1, 0, -1, 0, 1, 1, -1, 1, 0, 1, 1];

function snapNodes(lines: Line[], total: number) {
  const nodes = new Int32Array(total);
  const head = new Map<number, number>();
  let cap = Math.min(Math.max(total, 1), 1024);
  let px = new Float64Array(cap), py = new Float64Array(cap), next = new Int32Array(cap);
  let count = 0, cursor = 0;
  for (const line of lines) {
    const coords = line.coords;
    line.start = cursor;
    for (let i = 0; i < coords.length; i++) {
      const lng = coords[i][0], lat = coords[i][1];
      const kx = Math.max(Math.cos(lat * RAD), 0.01);
      const cx = Math.round(lng * CELLS_PER_DEG * kx);
      const cy = Math.round(lat * CELLS_PER_DEG);
      let node = -1;
      for (let o = 0; o < 18 && node < 0; o += 2) {
        let n = head.get((cx + NEIGHBORS[o]) * CELL_ROW + (cy + NEIGHBORS[o + 1]));
        if (n === undefined) continue;
        for (; n !== -1; n = next[n]) {
          const dx = (px[n] - lng) * kx, dy = py[n] - lat;
          if (dx * dx + dy * dy < SNAP_TOL_DEG2) {
            node = n;
            break;
          }
        }
      }
      if (node < 0) {
        if (count === cap) {
          cap = Math.min(cap * 2, total);
          const gx = new Float64Array(cap); gx.set(px); px = gx;
          const gy = new Float64Array(cap); gy.set(py); py = gy;
          const gn = new Int32Array(cap); gn.set(next); next = gn;
        }
        node = count++;
        px[node] = lng;
        py[node] = lat;
        const key = cx * CELL_ROW + cy;
        const prev = head.get(key);
        next[node] = prev === undefined ? -1 : prev;
        head.set(key, node);
      }
      nodes[cursor++] = node;
    }
    line.end = cursor;
  }
  return {nodes, px, py};
}

export function countSegments(geojson: GeoJSON): Segmented {
  const lines = extractLines(geojson);
  let total = 0;
  for (const line of lines) total += line.coords.length;
  const {nodes, px, py} = snapNodes(lines, total);

  const counts = new Map<number, number>();
  for (const line of lines) {
    for (let i = line.start! + 1; i < line.end!; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (a === b) continue;
      const key = a < b ? a * NODE_ROW + b : b * NODE_ROW + a;
      counts.set(key, (counts.get(key) || 0) + line.count);
    }
  }
  let maxCount = 1;
  for (const c of counts.values()) if (c > maxCount) maxCount = c;

  const emitted = new Set<number>();
  const features: Feature<LineString, SegmentProps>[] = [];
  let trackKm = 0, riddenKm = 0;
  for (const line of lines) {
    let run: Run | null = null;
    const flush = () => {
      if (run) features.push({
        type: 'Feature',
        properties: {count: run.count, trip: line.trip},
        geometry: {type: 'LineString', coordinates: run.coords},
      });
      run = null;
    };
    for (let i = line.start! + 1; i < line.end!; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (a === b) {
        flush();
        continue;
      }
      const key = a < b ? a * NODE_ROW + b : b * NODE_ROW + a;
      if (emitted.has(key)) {
        flush();
        continue;
      }
      emitted.add(key);
      const count = counts.get(key)!;
      const dx = (px[b] - px[a]) * Math.cos(py[a] * RAD), dy = py[b] - py[a];
      const len = KM_PER_DEG * Math.sqrt(dx * dx + dy * dy);
      trackKm += len;
      riddenKm += len * count;
      const end: Position = [px[b], py[b]];
      if (run && run.count === count) {
        run.coords.push(end);
      } else {
        flush();
        run = {count, coords: [[px[a], py[a]], end]};
      }
    }
    flush();
  }
  return {
    geojson: {type: 'FeatureCollection', features},
    maxCount,
    stats: {trackKm, riddenKm, trips: countTrips(geojson)},
  };
}

interface Run {
  count: number;
  coords: Position[];
}

const TICK_MIN_GAP = 0.13;
const TICK_CANDIDATES = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

export function legendTicks(maxCount: number): number[] {
  const lnMax = Math.log(maxCount);
  if (!(lnMax > 0)) return [maxCount];
  const ticks: number[] = [];
  for (const v of TICK_CANDIDATES) {
    if (v >= maxCount) break;
    const lnV = Math.log(v);
    const prev = ticks.length ? Math.log(ticks[ticks.length - 1]) : -Infinity;
    if ((lnV - prev) / lnMax < TICK_MIN_GAP) continue;
    if ((lnMax - lnV) / lnMax < TICK_MIN_GAP) continue;
    ticks.push(v);
  }
  ticks.push(maxCount);
  return ticks;
}
