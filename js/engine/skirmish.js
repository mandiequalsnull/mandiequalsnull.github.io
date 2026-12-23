// Real-time battle against one problem. Pure and deterministic so it can be
// tested and fast-forwarded ("Skip"). Positions are in lane units: squads start
// at x=0 and attack once they reach SK.attackX; the problem sits at x=100.

export const SK = Object.freeze({
  lanes: 3,
  squad: 4,
  speed: 30,
  attackX: 86,
  hitEvery: 0.5,
  hitsPerSoldier: 4,
  baseDamage: 2.2,
  mult: { strong: 3, fair: 1.5, weak: 0.5 },
  xpBonus: 0.15,
  supplyMax: 10,
  supplyStart: 6,
  supplyRegen: 1.25,
  cost: 3,
  stepHp: 90,
  defenseEvery: 1.2,
  defenseFrom: 55,
  boltTime: 0.25,
  perfect: 19,
  great: 32,
  timeLimit: 45,
});

export const GRADES = ['perfect', 'great', 'solved'];

export function ratingFor(step, unitId) {
  const base = step.counters[unitId] ?? 1;
  return base >= 3 ? 'strong' : base === 2 ? 'fair' : 'weak';
}

export function gradeForTime(t) {
  if (t <= SK.perfect) return 'perfect';
  if (t <= SK.great) return 'great';
  return 'solved';
}

export function createSkirmish({ steps, xp = {} }) {
  return {
    t: 0,
    step: 0,
    hp: SK.stepHp,
    steps,
    xp,
    soldiers: [],
    bolts: [],
    supply: SK.supplyStart,
    defenseCd: 1.2,
    nextId: 1,
    lane: 0,
    used: [],
    done: false,
    grade: null,
    events: [],
  };
}

export function damageFor(sk, unitId) {
  const step = sk.steps[Math.min(sk.step, sk.steps.length - 1)];
  return SK.baseDamage * SK.mult[ratingFor(step, unitId)] * (1 + SK.xpBonus * (sk.xp[unitId] ?? 0));
}

export const canDeploy = (sk) => !sk.done && sk.supply >= SK.cost;

export function deploy(sk, unitId) {
  if (!canDeploy(sk)) return false;
  const lane = sk.lane++ % SK.lanes;
  for (let i = 0; i < SK.squad; i++) {
    sk.soldiers.push({ id: sk.nextId++, unit: unitId, lane, slot: i, x: -i * 4, hitCd: i * 0.12, hits: 0 });
  }
  sk.supply -= SK.cost;
  if (!sk.used.includes(unitId)) sk.used.push(unitId);
  sk.events.push({ type: 'deploy', unit: unitId, lane });
  return true;
}

function finish(sk, reason) {
  sk.done = true;
  sk.grade = reason === 'timeout' ? 'solved' : gradeForTime(sk.t);
  sk.events.push({ type: 'done', grade: sk.grade, t: sk.t, reason });
}

export function step(sk, dt) {
  if (sk.done) return;
  sk.t += dt;
  sk.supply = Math.min(SK.supplyMax, sk.supply + SK.supplyRegen * dt);

  for (const s of sk.soldiers) {
    if (s.x < SK.attackX) {
      s.x = Math.min(SK.attackX, s.x + SK.speed * dt);
      continue;
    }
    s.hitCd -= dt;
    if (s.hitCd > 0) continue;
    s.hitCd += SK.hitEvery;
    const dmg = damageFor(sk, s.unit);
    sk.hp -= dmg;
    s.hits += 1;
    sk.events.push({ type: 'hit', id: s.id, unit: s.unit, lane: s.lane, dmg, rating: ratingFor(sk.steps[sk.step], s.unit) });
    if (sk.hp <= 0) {
      sk.events.push({ type: 'step', index: sk.step, win: sk.steps[sk.step].win });
      sk.step += 1;
      if (sk.step >= sk.steps.length) {
        finish(sk, 'solved');
        return;
      }
      sk.hp = SK.stepHp;
    }
  }

  // Soldiers leave after their hits are done.
  const spent = sk.soldiers.filter((s) => s.hits >= SK.hitsPerSoldier);
  if (spent.length) {
    for (const s of spent) sk.events.push({ type: 'spent', id: s.id, unit: s.unit, lane: s.lane, slot: s.slot });
    sk.soldiers = sk.soldiers.filter((s) => s.hits < SK.hitsPerSoldier);
  }

  // The problem fights back: it knocks out the closest soldier in range.
  sk.defenseCd -= dt;
  if (sk.defenseCd <= 0) {
    const targeted = new Set(sk.bolts.map((b) => b.id));
    const target = sk.soldiers.filter((s) => s.x >= SK.defenseFrom && !targeted.has(s.id)).sort((a, b) => b.x - a.x || a.id - b.id)[0];
    if (target) {
      sk.bolts.push({ id: target.id, t: SK.boltTime });
      sk.events.push({ type: 'fire', id: target.id, lane: target.lane, x: target.x });
      sk.defenseCd = SK.defenseEvery;
    } else {
      sk.defenseCd = 0.2;
    }
  }
  for (const b of sk.bolts) b.t -= dt;
  const landed = new Set(sk.bolts.filter((b) => b.t <= 0).map((b) => b.id));
  if (landed.size) {
    for (const s of sk.soldiers) if (landed.has(s.id)) sk.events.push({ type: 'down', id: s.id, unit: s.unit, lane: s.lane, x: s.x, slot: s.slot });
    sk.soldiers = sk.soldiers.filter((s) => !landed.has(s.id));
    sk.bolts = sk.bolts.filter((b) => b.t > 0);
  }

  if (sk.t >= SK.timeLimit) finish(sk, 'timeout');
}

// Best skill for the current step, when there is supply for it.
export function autoPick(sk, unitIds) {
  if (!canDeploy(sk)) return null;
  let best = null;
  for (const id of unitIds) {
    if (!best || damageFor(sk, id) > damageFor(sk, best)) best = id;
  }
  return best;
}

// Run to the end. `policy(sk)` returns a unit id to deploy (or null) each tick.
export function simulate(sk, policy, dt = 1 / 30) {
  while (!sk.done) {
    const pick = policy(sk);
    if (pick) deploy(sk, pick);
    step(sk, dt);
    sk.events.length = 0;
  }
  return sk;
}
