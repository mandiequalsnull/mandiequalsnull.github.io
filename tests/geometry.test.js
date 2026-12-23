import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORLD } from '../js/data/world.js';
import { buildGeometry, voronoi, polygonArea, pointInPolygon, clipHalfPlane } from '../js/engine/geometry.js';

test('clipHalfPlane keeps the side under the line', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const left = clipHalfPlane(square, 1, 0, 4);
  assert.equal(polygonArea(left), 40);
  assert.ok(left.every(([x]) => x <= 4 + 1e-9));
});

test('voronoi cells tile the bounds and contain their own site', () => {
  const sites = [[100, 100], [400, 120], [250, 380], [600, 500], [80, 520]];
  const bounds = { x0: 0, y0: 0, x1: 700, y1: 600 };
  const cells = voronoi(sites, bounds);
  const total = cells.reduce((a, c) => a + polygonArea(c), 0);
  assert.ok(Math.abs(total - 700 * 600) < 1e-6);
  cells.forEach((cell, i) => assert.ok(pointInPolygon(sites[i], cell), `site ${i} outside its cell`));
});

test('the campaign map is one connected graph with every settlement on land', () => {
  const geo = buildGeometry(WORLD);
  for (const p of WORLD.provinces) assert.ok(pointInPolygon([p.x, p.y], geo.land), `${p.id} is off the map`);

  const adj = Object.fromEntries(WORLD.provinces.map((p) => [p.id, new Set()]));
  for (const [a, b] of geo.links) {
    assert.notEqual(a, b);
    adj[a].add(b);
    adj[b].add(a);
  }
  const seen = new Set([WORLD.start]);
  const queue = [WORLD.start];
  while (queue.length) for (const n of adj[queue.shift()]) if (!seen.has(n) && seen.add(n)) queue.push(n);
  assert.equal(seen.size, WORLD.provinces.length);
});

test('geometry is deterministic for a seed', () => {
  const a = buildGeometry(WORLD);
  const b = buildGeometry(WORLD);
  assert.deepEqual(a.links, b.links);
  assert.deepEqual(a.shapes.forge, b.shapes.forge);
});

test('every province points at a dossier section that exists', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const p of WORLD.provinces) assert.match(html, new RegExp(`id="${p.section}"`), `missing section #${p.section}`);
  for (const u of WORLD.units) assert.match(html, new RegExp(`data-unit="${u.id}"`), `missing roster entry ${u.id}`);
});
