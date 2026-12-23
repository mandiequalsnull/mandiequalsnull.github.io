export const RULES = Object.freeze({
  mpPerTurn: 2,
  startCredits: 50,
  beaconRequirement: 5,
  extraMoveCost: 40,
  trainCost: 60,
  maxXp: 3,
  battleCredits: 20,
  projectsScore: 10,
  contactScore: 25,
});

export const SAVE_VERSION = 2;

export function createModel(world, links) {
  const byId = Object.fromEntries(world.provinces.map((p) => [p.id, p]));
  const adj = Object.fromEntries(world.provinces.map((p) => [p.id, []]));
  for (const [a, b] of links) {
    if (!adj[a] || !adj[b]) throw new Error(`Unknown link ${a}-${b}`);
    if (!adj[a].includes(b)) adj[a].push(b);
    if (!adj[b].includes(a)) adj[b].push(a);
  }
  const unitsById = Object.fromEntries(world.units.map((u) => [u.id, u]));
  const contested = world.provinces.filter((p) => p.kind === 'contested').map((p) => p.id);
  const beacon = world.provinces.find((p) => p.kind === 'beacon')?.id ?? null;
  return { world, byId, adj, units: world.units, unitsById, contested, beacon, start: world.start };
}

const clone = (s) => JSON.parse(JSON.stringify(s));

function reveal(model, state, id) {
  const seen = new Set(state.seen);
  seen.add(id);
  for (const n of model.adj[id]) seen.add(n);
  state.seen = [...seen];
}

export function newCampaign(model) {
  const state = {
    v: SAVE_VERSION,
    turn: 1,
    credits: RULES.startCredits,
    score: 0,
    army: { at: model.start, mp: RULES.mpPerTurn, dest: null, forced: false },
    owner: Object.fromEntries(model.world.provinces.map((p) => [p.id, p.owner])),
    seen: [],
    xp: Object.fromEntries(model.units.map((u) => [u.id, 0])),
    battles: {},
    beacon: false,
    victory: null,
  };
  for (const [id, o] of Object.entries(state.owner)) if (o === 'player') reveal(model, state, id);
  return state;
}

export const claimedCount = (model, state) => model.contested.filter((id) => state.owner[id] === 'player').length;

export function income(model, state) {
  return model.world.provinces.reduce((sum, p) => sum + (state.owner[p.id] === 'player' ? p.yield : 0), 0);
}

// Shortest path. Intermediate stops must not be enemy-held; the target can be.
export function findPath(model, state, from, to) {
  if (from === to) return [from];
  const prev = { [from]: null };
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of model.adj[cur]) {
      if (n in prev) continue;
      prev[n] = cur;
      if (n === to) {
        const path = [to];
        let c = cur;
        while (c !== null) {
          path.unshift(c);
          c = prev[c];
        }
        return path;
      }
      if (state.owner[n] !== 'enemy') queue.push(n);
    }
  }
  return null;
}

// What happens if the army is ordered to `to`. turnsAway 0 means this turn.
export function planMarch(model, state, to) {
  const path = findPath(model, state, state.army.at, to);
  if (!path) {
    const blockers = model.adj[to].filter((n) => state.owner[n] === 'enemy');
    return { path: null, hops: Infinity, attack: false, turnsAway: Infinity, blockers };
  }
  const hops = path.length - 1;
  const attack = state.owner[to] === 'enemy';
  const turnsAway = hops <= state.army.mp ? 0 : Math.ceil((hops - state.army.mp) / RULES.mpPerTurn);
  return { path, hops, attack, turnsAway, blockers: [] };
}

function arrive(model, state, id) {
  const p = model.byId[id];
  if (p.kind === 'frontier' && state.owner[id] !== 'player') {
    state.owner[id] = 'player';
    state.score += RULES.projectsScore;
    return 'charted';
  }
  if (p.kind === 'beacon' && !state.beacon) {
    if (claimedCount(model, state) < RULES.beaconRequirement) return 'beacon-locked';
    state.beacon = true;
    state.owner[id] = 'player';
    state.score += RULES.contactScore;
    state.victory = { type: isTotal(model, state) ? 'total' : 'minor', turn: state.turn };
    return 'beacon-lit';
  }
  return null;
}

const isTotal = (model, state) => state.beacon && claimedCount(model, state) === model.contested.length;

// Moves as far as movement allows. Stops next to an enemy target and reports the battle.
export function march(model, state, to) {
  const plan = planMarch(model, state, to);
  if (!plan.path) return { state, steps: [], battle: null, arrived: false, event: null, error: 'blocked' };
  const next = clone(state);
  const walkable = plan.attack ? plan.hops - 1 : plan.hops;
  const walk = Math.min(walkable, next.army.mp);
  const steps = plan.path.slice(1, walk + 1);
  for (const id of steps) reveal(model, next, id);
  next.army.at = plan.path[walk];
  next.army.mp -= walk;
  next.army.dest = to === next.army.at ? null : to;

  if (walk < walkable) return { state: next, steps, battle: null, arrived: false, event: 'en-route' };
  if (plan.attack) {
    if (next.army.mp >= 1) return { state: next, steps, battle: to, arrived: false, event: 'battle' };
    return { state: next, steps, battle: null, arrived: false, event: 'en-route' };
  }
  next.army.dest = null;
  const event = arrive(model, next, to);
  return { state: next, steps, battle: null, arrived: true, event };
}

export const BATTLE_GRADES = ['perfect', 'great', 'solved'];
const GRADE_SCORE = { perfect: 40, great: 28, solved: 15 };

export function canAttack(model, state, provinceId) {
  return (
    state.owner[provinceId] === 'enemy' &&
    model.adj[state.army.at].includes(provinceId) &&
    state.army.mp >= 1
  );
}

// Apply a finished battle: `outcome` comes from the skirmish ({ grade, used, time }).
export function resolveBattle(model, state, provinceId, outcome) {
  if (!canAttack(model, state, provinceId)) throw new Error('Army cannot attack that region now');
  const { grade, used = [], time = null } = outcome;
  if (!BATTLE_GRADES.includes(grade)) throw new Error(`Unknown grade ${grade}`);
  if (used.some((u) => !model.unitsById[u])) throw new Error('Unknown unit');

  const next = clone(state);
  next.owner[provinceId] = 'player';
  next.army.at = provinceId;
  next.army.mp = 0;
  next.army.dest = null;
  for (const u of new Set(used)) next.xp[u] = Math.min(RULES.maxXp, next.xp[u] + 1);
  const score = GRADE_SCORE[grade];
  next.score += score;
  next.credits += RULES.battleCredits;
  next.battles[provinceId] = { grade, time: time === null ? null : Number(time.toFixed(1)), turn: next.turn };
  reveal(model, next, provinceId);
  if (isTotal(model, next)) next.victory = { type: 'total', turn: next.turn };
  return { state: next, reward: { score, credits: RULES.battleCredits } };
}

export function endTurn(model, state) {
  const next = clone(state);
  const gained = income(model, next);
  next.turn += 1;
  next.credits += gained;
  next.army.mp = RULES.mpPerTurn;
  next.army.forced = false;
  return { state: next, income: gained };
}

export function extraMove(state) {
  if (state.army.forced || state.credits < RULES.extraMoveCost) return null;
  const next = clone(state);
  next.credits -= RULES.extraMoveCost;
  next.army.mp += 1;
  next.army.forced = true;
  return next;
}

export function train(state, unitId) {
  if (!(unitId in state.xp) || state.xp[unitId] >= RULES.maxXp || state.credits < RULES.trainCost) return null;
  const next = clone(state);
  next.credits -= RULES.trainCost;
  next.xp[unitId] += 1;
  return next;
}

// Nearest unclaimed target, so the advisor can point somewhere useful.
export function suggestTarget(model, state) {
  if (!state.beacon && claimedCount(model, state) >= RULES.beaconRequirement) return model.beacon;
  let best = null;
  for (const id of model.contested) {
    if (state.owner[id] === 'player') continue;
    const plan = planMarch(model, state, id);
    if (plan.path && (!best || plan.hops < best.hops)) best = { id, hops: plan.hops };
  }
  return best?.id ?? (state.beacon ? null : model.beacon);
}

export function rankTitle(model, state) {
  const solved = claimedCount(model, state);
  const perfect = Object.values(state.battles).filter((b) => b.grade === 'perfect').length;
  if (solved === model.contested.length && perfect === model.contested.length) return 'Flawless run';
  if (solved === model.contested.length) return 'Every problem solved';
  if (perfect >= 4) return 'Strong run';
  return 'Good run';
}

export function serialize(state) {
  return JSON.stringify(state);
}

export function restore(model, raw) {
  if (!raw) return null;
  let s;
  try {
    s = JSON.parse(raw);
  } catch {
    return null;
  }
  const ok =
    s &&
    s.v === SAVE_VERSION &&
    Number.isInteger(s.turn) &&
    typeof s.credits === 'number' &&
    typeof s.score === 'number' &&
    s.army &&
    model.byId[s.army.at] &&
    model.world.provinces.every((p) => ['player', 'enemy', 'neutral'].includes(s.owner?.[p.id])) &&
    model.units.every((u) => Number.isInteger(s.xp?.[u.id])) &&
    Array.isArray(s.seen);
  return ok ? s : null;
}
