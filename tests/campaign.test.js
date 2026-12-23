import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD } from '../js/data/world.js';
import { buildGeometry } from '../js/engine/geometry.js';
import * as C from '../js/engine/campaign.js';

const model = C.createModel(WORLD, buildGeometry(WORLD).links);
const fresh = () => C.newCampaign(model);
const enemyNeighbor = (state) => model.adj[state.army.at].find((n) => state.owner[n] === 'enemy');

// Win a region outright, wherever the army is, for setting up later scenarios.
function conquer(state, id, grade = 'perfect') {
  const s = JSON.parse(JSON.stringify(state));
  s.army.at = model.adj[id][0];
  s.army.mp = 1;
  return C.resolveBattle(model, s, id, { grade, used: ['legion'], time: 12 }).state;
}

test('a new campaign starts at the capital with full movement and its neighbors revealed', () => {
  const s = fresh();
  assert.equal(s.army.at, WORLD.start);
  assert.equal(s.army.mp, C.RULES.mpPerTurn);
  for (const n of model.adj[WORLD.start]) assert.ok(s.seen.includes(n));
});

test('paths never pass through enemy territory, but can end in it', () => {
  const s = fresh();
  for (const id of model.contested) {
    const path = C.findPath(model, s, s.army.at, id);
    if (!path) continue;
    for (const step of path.slice(1, -1)) assert.notEqual(s.owner[step], 'enemy');
  }
  assert.equal(C.findPath(model, s, s.army.at, 'gates'), null);
});

test('marching on an adjacent enemy opens a battle without spending movement', () => {
  const s = fresh();
  const target = enemyNeighbor(s);
  const r = C.march(model, s, target);
  assert.equal(r.battle, target);
  assert.equal(r.state.army.at, s.army.at);
  assert.equal(r.state.army.mp, s.army.mp);
});

test('long marches stop when movement runs out and resume after end turn', () => {
  let s = conquer(fresh(), 'forge');
  s = conquer(s, 'wells');
  s.army.at = 'keep';
  s.army.mp = 1;
  const r = C.march(model, s, 'wells');
  assert.equal(r.event, 'en-route');
  assert.equal(r.state.army.mp, 0);
  assert.equal(r.state.army.dest, 'wells');
  const next = C.endTurn(model, r.state).state;
  assert.equal(next.army.mp, C.RULES.mpPerTurn);
  assert.equal(next.army.dest, 'wells');
  assert.equal(C.march(model, next, 'wells').arrived, true);
});

test('end turn pays income from owned regions', () => {
  const s = conquer(fresh(), 'forge');
  const { state, income } = C.endTurn(model, s);
  assert.equal(income, model.byId.keep.yield + model.byId.forge.yield);
  assert.equal(state.credits, s.credits + income);
  assert.equal(state.turn, s.turn + 1);
});

test('winning a battle claims the region, ends movement and trains the skills used', () => {
  const s = fresh();
  const target = enemyNeighbor(s);
  const { state, reward } = C.resolveBattle(model, s, target, { grade: 'great', used: ['legion', 'sync', 'legion'], time: 24.31 });
  assert.equal(state.owner[target], 'player');
  assert.equal(state.army.at, target);
  assert.equal(state.army.mp, 0);
  assert.equal(state.xp.legion, 1);
  assert.equal(state.xp.sync, 1);
  assert.equal(state.xp.watch, 0);
  assert.deepEqual(state.battles[target], { grade: 'great', time: 24.3, turn: 1 });
  assert.equal(state.credits, s.credits + C.RULES.battleCredits);
  assert.equal(state.score, s.score + reward.score);
});

test('better grades score more', () => {
  const s = fresh();
  const target = enemyNeighbor(s);
  const score = (grade) => C.resolveBattle(model, s, target, { grade, used: [] }).reward.score;
  assert.ok(score('perfect') > score('great'));
  assert.ok(score('great') > score('solved'));
});

test('battles can only start next to an unsolved region, with movement left', () => {
  const s = fresh();
  assert.throws(() => C.resolveBattle(model, s, 'gates', { grade: 'perfect', used: [] }), /cannot attack/);
  assert.throws(() => C.resolveBattle(model, { ...s, army: { ...s.army, mp: 0 } }, enemyNeighbor(s), { grade: 'perfect', used: [] }), /cannot attack/);
  assert.throws(() => C.resolveBattle(model, s, enemyNeighbor(s), { grade: 'heroic', used: [] }), /Unknown grade/);
});

test('the beacon stays dark until enough regions are held, then wins the campaign', () => {
  let s = fresh();
  const order = ['forge', 'flats', 'narrows', 'wells', 'ridge', 'gates'];
  s = conquer(s, 'forge');
  s.army.at = 'gates';
  s.owner.gates = 'player';
  s.army.mp = 1;
  let r = C.march(model, s, 'beacon');
  assert.equal(r.event, 'beacon-locked');
  assert.equal(r.state.beacon, false);

  s = fresh();
  for (const id of order.slice(0, C.RULES.beaconRequirement)) s = conquer(s, id);
  s = conquer(s, 'gates');
  s.army.mp = 2;
  r = C.march(model, s, 'beacon');
  assert.equal(r.event, 'beacon-lit');
  assert.equal(r.state.victory.type, 'minor');

  let after = r.state;
  for (const id of model.contested) if (after.owner[id] !== 'player') after = conquer(after, id);
  assert.equal(after.victory.type, 'total');
});

test('charting the frontier claims it and adds renown', () => {
  let s = conquer(fresh(), 'storm');
  s.army.mp = 1;
  const r = C.march(model, s, 'frontier');
  assert.equal(r.event, 'charted');
  assert.equal(r.state.owner.frontier, 'player');
  assert.equal(r.state.score, s.score + C.RULES.projectsScore);
});

test('extra moves and training cost credits and respect their limits', () => {
  const s = fresh();
  const extra = C.extraMove(s);
  assert.equal(extra.army.mp, s.army.mp + 1);
  assert.equal(extra.credits, s.credits - C.RULES.extraMoveCost);
  assert.equal(C.extraMove(extra), null);

  const rich = { ...s, credits: 1000, xp: { ...s.xp, legion: C.RULES.maxXp } };
  assert.equal(C.train(rich, 'legion'), null);
  assert.equal(C.train(rich, 'sync').xp.sync, 1);
  assert.equal(C.train({ ...s, credits: 0 }, 'sync'), null);
});

test('saves round-trip and bad saves are ignored', () => {
  const s = conquer(fresh(), 'forge');
  assert.deepEqual(C.restore(model, C.serialize(s)), s);
  assert.equal(C.restore(model, 'not json'), null);
  assert.equal(C.restore(model, JSON.stringify({ ...s, v: 99 })), null);
  assert.equal(C.restore(model, JSON.stringify({ ...s, army: { ...s.army, at: 'nowhere' } })), null);
});

test('the advisor suggests the closest unclaimed region, then the beacon', () => {
  const s = fresh();
  const first = C.suggestTarget(model, s);
  assert.ok(model.adj[s.army.at].includes(first));
  let t = s;
  for (const id of ['forge', 'flats', 'narrows', 'wells', 'ridge']) t = conquer(t, id);
  assert.equal(C.suggestTarget(model, t), model.beacon);
});
