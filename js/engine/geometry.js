import { createNoise2D, fbm } from './rng.js';

// Keep the part of `poly` where nx*x + ny*y <= c (Sutherland-Hodgman, one plane).
export function clipHalfPlane(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if (da <= 0 !== db <= 0) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
    }
  }
  return out;
}

function dedupe(poly, eps = 1e-6) {
  const out = [];
  for (const p of poly) {
    const q = out[out.length - 1];
    if (!q || Math.abs(p[0] - q[0]) > eps || Math.abs(p[1] - q[1]) > eps) out.push(p);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (out.length > 1 && Math.abs(first[0] - last[0]) <= eps && Math.abs(first[1] - last[1]) <= eps) out.pop();
  return out;
}

// Voronoi cells by clipping the bounds with the bisector of every other site.
export function voronoi(sites, bounds) {
  const { x0, y0, x1, y1 } = bounds;
  return sites.map((s, i) => {
    let poly = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    for (let j = 0; j < sites.length; j++) {
      if (i === j) continue;
      const t = sites[j];
      const nx = t[0] - s[0];
      const ny = t[1] - s[1];
      const c = (t[0] * t[0] + t[1] * t[1] - s[0] * s[0] - s[1] * s[1]) / 2;
      poly = clipHalfPlane(poly, nx, ny, c);
      if (poly.length === 0) break;
    }
    return dedupe(poly);
  });
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(a) / 2;
}

export function pointInPolygon(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

// Pairs of cells that share a Voronoi edge. Each entry: { a, b, edge: [p, q] }.
export function sharedEdges(sites, cells, minLength = 1) {
  const out = [];
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    for (let k = 0; k < cell.length; k++) {
      const p = cell[k];
      const q = cell[(k + 1) % cell.length];
      if (Math.sqrt(d2(p, q)) < minLength) continue;
      for (let j = i + 1; j < sites.length; j++) {
        const tol = 1e-6 * Math.max(1, d2(sites[i], sites[j]));
        const ep = Math.abs(d2(p, sites[i]) - d2(p, sites[j]));
        const eq = Math.abs(d2(q, sites[i]) - d2(q, sites[j]));
        if (ep < tol + 1e-3 && eq < tol + 1e-3) out.push({ a: i, b: j, edge: [p, q] });
      }
    }
  }
  return out;
}

// Smooth 2D displacement field so shared borders bend the same way in both cells.
export function createWarp(seed, amplitude = 16, scale = 110) {
  const nx = createNoise2D(seed);
  const ny = createNoise2D(seed + 101);
  return (x, y) => [
    x + amplitude * fbm(nx, x / scale, y / scale, 3),
    y + amplitude * fbm(ny, x / scale, y / scale, 3),
  ];
}

export function warpPolygon(poly, warp, step = 9) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.sqrt(d2(a, b));
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push(warp(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
    }
  }
  return out;
}

export function blob({ cx, cy, rx, ry, seed, points = 180, roughness = 0.16 }) {
  const n = createNoise2D(seed);
  const out = [];
  for (let i = 0; i < points; i++) {
    const t = (i / points) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const r = 1 + roughness * fbm(n, c * 1.6 + 5, s * 1.6 + 5, 4) + 0.05 * Math.sin(t * 3 + 1.3);
    out.push([cx + rx * r * c, cy + ry * r * s]);
  }
  return out;
}

export function toPath(poly, precision = 1) {
  const f = (v) => v.toFixed(precision);
  return `M${poly.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z`;
}

// Gentle curved road between two settlements, bending along the shared border normal.
export function roadCurve(a, b, bend = 0.12) {
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return { a, b, c: [mx - dy * bend, my + dx * bend] };
}

export function curvePoint({ a, b, c }, t) {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

export function buildGeometry(world) {
  const { w, h } = world.size;
  const sites = world.provinces.map((p) => [p.x, p.y]);
  const cells = voronoi(sites, { x0: -40, y0: -40, x1: w + 40, y1: h + 40 });
  const land = blob({ ...world.land, seed: world.seed + 7 });
  const blocked = new Set((world.blocked || []).map(([a, b]) => [a, b].sort().join('|')));

  const links = [];
  for (const { a, b, edge } of sharedEdges(sites, cells)) {
    const [p, q] = edge;
    const samples = [0.25, 0.5, 0.75].map((t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    const onLand = samples.filter((s) => pointInPolygon(s, land)).length >= 2;
    const ida = world.provinces[a].id;
    const idb = world.provinces[b].id;
    if (onLand && !blocked.has([ida, idb].sort().join('|'))) links.push([ida, idb]);
  }

  const warp = createWarp(world.seed + 3);
  const shapes = {};
  world.provinces.forEach((p, i) => {
    shapes[p.id] = warpPolygon(cells[i], warp);
  });

  const roads = {};
  for (const [a, b] of links) {
    const pa = world.provinces.find((p) => p.id === a);
    const pb = world.provinces.find((p) => p.id === b);
    roads[`${a}|${b}`] = roadCurve([pa.x, pa.y], [pb.x, pb.y]);
  }

  return { cells, shapes, land, links, roads };
}

export function roadBetween(geo, from, to) {
  const fwd = geo.roads[`${from}|${to}`];
  if (fwd) return { curve: fwd, reverse: false };
  const back = geo.roads[`${to}|${from}`];
  if (back) return { curve: back, reverse: true };
  return null;
}
