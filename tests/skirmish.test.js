import test from 'node:test';
import assert from 'node:assert/strict';
import { WORLD } from '../js/data/world.js';
import * as S from '../js/engine/skirmish.js';

const ids = WORLD.units.map((u) => u.id);
const problems = WORLD.provinces.filter((p) => p.problem);
const run = (p, policy, xp = {}) => S.simulate(S.createSkirmish({ steps: p.problem.steps, xp }), policy);
const only = (rating) => (sk) => (S.canDeploy(sk) ? ids.find((id) => S.ratingFor(sk.steps[sk.step], id) === rating) ?? null : null);

test('every problem has three steps and a strong skill for each', () => {
  for (const p of problems) {
    assert.equal(p.problem.steps.length, 3, p.id);
    for (const st of p.problem.steps) {
      assert.ok(ids.some((id) => S.ratingFor(st, id) === 'strong'), `${p.id}: ${st.name}`);
      assert.ok(Object.keys(st.counters).every((id) => ids.includes(id)), `${p.id}: unknown skill in ${st.name}`);
    }
  }
});

test('picking the right skills earns a perfect grade on every problem', () => {
  for (const p of problems) {
    const sk = run(p, (s) => S.autoPick(s, ids));
    assert.equal(sk.grade, 'perfect', `${p.id} took ${sk.t.toFixed(1)}s`);
    assert.equal(sk.step, 3);
  }
});

test('sending only weak skills is much slower and never perfect', () => {
  for (const p of problems) {
    const best = run(p, (s) => S.autoPick(s, ids)).t;
    const weak = run(p, only('weak'));
    assert.notEqual(weak.grade, 'perfect', p.id);
    assert.ok(weak.t > best * 1.5, `${p.id}: weak ${weak.t.toFixed(1)}s vs best ${best.toFixed(1)}s`);
  }
});

test('trained skills finish faster', () => {
  const p = problems[0];
  const raw = run(p, (s) => S.autoPick(s, ids)).t;
  const trained = run(p, (s) => S.autoPick(s, ids), Object.fromEntries(ids.map((id) => [id, 3]))).t;
  assert.ok(trained < raw);
});

test('deploying costs supply, and a battle with no squads ends at the time limit', () => {
  const sk = S.createSkirmish({ steps: problems[0].problem.steps });
  const before = sk.supply;
  assert.equal(S.deploy(sk, 'legion'), true);
  assert.equal(sk.supply, before - S.SK.cost);
  assert.equal(sk.soldiers.length, S.SK.squad);
  while (sk.supply >= S.SK.cost) S.deploy(sk, 'sync');
  assert.equal(S.deploy(sk, 'legion'), false, 'not enough supply left');

  const idle = S.simulate(S.createSkirmish({ steps: problems[0].problem.steps }), () => null);
  assert.equal(idle.grade, 'solved');
  assert.ok(idle.t >= S.SK.timeLimit);
});

test('grades follow time', () => {
  assert.equal(S.gradeForTime(S.SK.perfect), 'perfect');
  assert.equal(S.gradeForTime(S.SK.perfect + 1), 'great');
  assert.equal(S.gradeForTime(S.SK.great + 1), 'solved');
});
