import { WORLD } from './data/world.js';
import { buildGeometry } from './engine/geometry.js';
import * as C from './engine/campaign.js';
import { SK } from './engine/skirmish.js';
import { MapView, makeTerrainUrl } from './ui/map.js';
import { Hud } from './ui/hud.js';
import { Panel } from './ui/panel.js';
import { Battle } from './ui/battle.js';
import { Sfx } from './ui/audio.js';
import { Particles } from './ui/particles.js';
import { h, icon, chevrons, trapFocus, sleep } from './ui/dom.js';

const SAVE_KEY = 'campaign.save.v2';
const PREFS_KEY = 'campaign.prefs.v1';
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode: play without saving */
    }
  },
};

const app = document.getElementById('app');
app.hidden = false;

const geo = buildGeometry(WORLD);
const model = C.createModel(WORLD, geo.links);
const sfx = new Sfx();
const prefs = { sound: false, tips: [], ...safeParse(store.get(PREFS_KEY)) };
sfx.setEnabled(false);

let state = C.restore(model, store.get(SAVE_KEY)) || C.newCampaign(model);
let selected = null;
let hoverId = null;
let busy = false;
let lastFocus = null;
let enteredMap = false;
let lastVictory = state.victory?.type ?? null;

const map = new MapView(document.getElementById('map'), document.getElementById('minimap'), {
  model,
  geo,
  onSelect: (id, opts) => select(id, opts),
  onHover: (id) => hover(id),
});
const hud = new Hud({ model, onUnit: (id) => openUnit(id), onAdvisorAction: (id) => advisorAction(id) });
const panel = new Panel(document.getElementById('panel'), {
  model,
  onOrder: (order, id) => order === 'force' ? forceMarch(id) : order === 'end-turn' ? endTurn() : march(id),
  onClose: (id) => {
    selected = null;
    map.clearRoute();
    renderAll();
    if (id) map.focusSettlement(id);
  },
});
const battle = new Battle(document.getElementById('battle'), { model, sfx });
const titleSand = new Particles(document.getElementById('title-sand'), 'title');
const wind = new Particles(document.getElementById('wind'), 'wind');
const dialog = document.getElementById('dialog');
const titleScreen = document.getElementById('title-screen');

function safeParse(raw) {
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

const save = () => store.set(SAVE_KEY, C.serialize(state));
const savePrefs = () => store.set(PREFS_KEY, JSON.stringify(prefs));
const hasProgress = () => state.turn > 1 || Object.keys(state.battles).length > 0 || state.army.at !== model.start;

function renderAll() {
  map.render(state, { selected });
  hud.render(state);
  panel.refresh(state);
  if (selected && selected !== state.army.at) map.showRoute(C.planMarch(model, state, selected), state.army.mp);
  else if (!hoverId) map.clearRoute();
}

// ---------- Views ----------
function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  const target = hash && document.getElementById(hash);
  if (hash === 'map') setView('map');
  else if (hash === 'dossier' || target?.closest?.('#dossier')) setView('dossier', hash === 'dossier' ? null : target);
  else setView('title');
}

function setView(view, target) {
  const dossier = view === 'dossier';
  document.body.classList.toggle('show-dossier', dossier);
  if (dossier) {
    titleSand.stop();
    wind.stop();
    requestAnimationFrame(() => {
      if (target) target.scrollIntoView();
      else window.scrollTo(0, 0);
      document.getElementById('dossier').focus({ preventScroll: true });
    });
    return;
  }
  app.dataset.view = view;
  window.scrollTo(0, 0);
  for (const el of app.children) if (el !== titleScreen && el.id !== 'live') el.inert = view === 'title';
  titleScreen.inert = view !== 'title';
  if (view === 'title') {
    wind.stop();
    titleSand.start();
    const cont = document.getElementById('btn-continue');
    const begin = document.getElementById('btn-begin');
    cont.hidden = !hasProgress();
    cont.querySelector('span').textContent = `Continue · Turn ${state.turn}`;
    begin.querySelector('span').textContent = hasProgress() ? 'New campaign' : 'Begin campaign';
    begin.classList.toggle('btn-primary', !hasProgress());
    cont.classList.toggle('btn-primary', hasProgress());
  } else {
    titleSand.stop();
    wind.start();
    map.resize();
    renderAll();
    if (!enteredMap) {
      enteredMap = true;
      map.home(false);
    }
    if (!state.battles || Object.keys(state.battles).length === 0) tip('intro');
    setTimeout(() => document.getElementById('map').focus({ preventScroll: true }), 50);
  }
}

window.addEventListener('hashchange', route);

document.getElementById('btn-begin').addEventListener('click', () => {
  if (hasProgress()) {
    confirmNew(() => go('map'));
    return;
  }
  go('map');
});
document.getElementById('btn-continue').addEventListener('click', () => go('map'));

function go(hash) {
  if (location.hash === `#${hash}`) route();
  else location.hash = hash;
}

// Title parallax
titleScreen.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const x = e.clientX / window.innerWidth - 0.5;
  titleScreen.querySelectorAll('.dune-layer').forEach((l, i) => (l.style.transform = `translateX(${-x * (i + 1) * 14}px)`));
});

// ---------- Map interaction ----------
function hover(id) {
  hoverId = id;
  map.setHover(id);
  if (busy) return;
  const target = id || selected;
  if (target && target !== state.army.at) map.showRoute(C.planMarch(model, state, target), state.army.mp);
  else map.clearRoute();
}

function select(id, { keyboard = false } = {}) {
  if (busy) return;
  selected = id;
  sfx.play('select');
  hud.toggleObjectives(state, false);
  renderAll();
  panel.open(id, state, { focus: keyboard });
  map.focusProvince(id);
  const p = model.byId[id];
  if (state.owner[id] === 'enemy') tip('first-problem');
  hud.announce(`${p.name}, ${p.label}.`);
}

async function march(target) {
  if (busy) return;
  busy = true;
  const from = state.army.at;
  const res = C.march(model, state, target);
  if (res.error) {
    sfx.play('error');
    hud.toast('No open road');
    busy = false;
    return;
  }
  state = res.state;
  save();
  if (res.steps.length) {
    sfx.play('march');
    map.clearRoute();
    await map.animateMarch(from, res.steps, () => sfx.play('march'));
  }
  renderAll();
  busy = false;

  const p = model.byId[target];
  if (res.battle) {
    await startBattle(res.battle);
  } else if (res.event === 'en-route') {
    const plan = C.planMarch(model, state, target);
    const left = Math.max(1, plan.turnsAway);
    hud.toast(`Marching on <b>${p.name}</b> · ${left} turn${left > 1 ? 's' : ''} to go`);
    tip('no-mp', true);
  } else if (res.event === 'charted') {
    sfx.play('victory');
    hud.banner(`${p.name} visited`, `+${C.RULES.projectsScore} score`);
    hud.announce(`${p.name} visited.`);
  } else if (res.event === 'beacon-locked') {
    hud.advise({ id: `locked-${state.turn}`, title: 'Contact', text: `Solve ${C.RULES.beaconRequirement} problems to win here. You have ${C.claimedCount(model, state)}. My contact details are in the panel either way.` });
  } else if (res.event === 'beacon-lit') {
    sfx.play('victory');
    hud.banner('Campaign won', 'Thanks for playing');
  }
  if (state.army.mp === 0 && !res.battle) tip('no-mp');
  checkVictory();
}

function forceMarch(target) {
  const next = C.extraMove(state);
  if (!next) {
    sfx.play('error');
    return;
  }
  state = next;
  hud.toast(`Extra move · <b>-${C.RULES.extraMoveCost}</b> credits`);
  save();
  renderAll();
  march(target);
}

async function startBattle(id) {
  busy = true;
  map.clearRoute();
  const outcome = await battle.open(id, state);
  if (!outcome) {
    hud.toast('Retreated. Try again any time.');
    busy = false;
    renderAll();
    return;
  }
  const from = state.army.at;
  state = C.resolveBattle(model, state, id, outcome).state;
  save();
  await map.animateMarch(from, [id]);
  busy = false;
  selected = id;
  renderAll();
  const p = model.byId[id];
  const label = { perfect: 'Perfect', great: 'Great', solved: 'Solved' }[outcome.grade];
  hud.banner(`${p.name} solved`, label);
  hud.announce(`${p.name} solved. ${label}.`);
  panel.open(id, state);
  map.focusProvince(id);
  const claimed = C.claimedCount(model, state);
  if (claimed >= C.RULES.beaconRequirement && !state.beacon) tip('beacon-ready', true);
  else tip('first-win');
  checkVictory();
}

async function endTurn() {
  if (busy) return;
  busy = true;
  const r = C.endTurn(model, state);
  state = r.state;
  save();
  sfx.play('turn');
  hud.banner(`Turn ${state.turn}`, `+${r.income} credits`);
  hud.announce(`Turn ${state.turn}. Gained ${r.income} credits.`);
  hud.advise(null);
  renderAll();
  await sleep(1100);
  busy = false;
  if (state.army.dest) await march(state.army.dest);
}

function checkVictory() {
  const type = state.victory?.type ?? null;
  if (!type || type === lastVictory) return;
  lastVictory = type;
  setTimeout(() => openVictory(type), 900);
}

// ---------- Advisor ----------
const TIPS = {
  intro: {
    title: 'How to play',
    text: 'Each place on the map is a real problem I solved. Tap one to read about it. Move your flag next to a problem and hit "Solve this" to start a battle.',
    actions: [{ id: 'suggest', label: 'Show me where to start' }],
  },
  'first-problem': {
    title: 'Tip',
    text: 'In battle, tap a skill to send a squad at the problem. Each problem has 3 steps, and each step is weak to different skills. Look for the green "Strong" tags.',
  },
  'no-mp': {
    title: 'Tip',
    text: 'You are out of moves. End the turn to move again. Solved places earn credits every turn.',
    actions: [{ id: 'end-turn', label: 'End turn' }],
  },
  'first-win': {
    title: 'Tip',
    text: 'Skills you use in battle level up and hit harder. You can also train them with credits: tap a skill in the bottom bar.',
    actions: [{ id: 'suggest', label: 'Next problem' }],
  },
  'beacon-ready': {
    title: 'You can win now',
    text: `${C.RULES.beaconRequirement} problems solved. Move to Contact to win, or keep going and solve all 8.`,
    actions: [{ id: 'go-beacon', label: 'Show Contact' }],
  },
};

function tip(id, force = false) {
  if (!force && prefs.tips.includes(id)) return;
  if (!prefs.tips.includes(id)) prefs.tips.push(id);
  savePrefs();
  hud.advise({ id, ...TIPS[id] });
}

function advisorAction(id) {
  hud.advise(null);
  if (id === 'suggest') {
    const t = C.suggestTarget(model, state);
    if (t) select(t);
  } else if (id === 'end-turn') endTurn();
  else if (id === 'go-beacon') select(model.beacon);
}

// ---------- Dialogs ----------
function openDialog(children, { narrow = true, label = 'dialog-title' } = {}) {
  lastFocus = document.activeElement;
  const card = h('div', { class: `modal-card hud-frame${narrow ? ' narrow' : ''}` },
    h('button', { class: 'icon-btn close', 'aria-label': 'Close', onclick: closeDialog }, icon('i-close')),
    ...children);
  dialog.setAttribute('aria-labelledby', label);
  dialog.replaceChildren(card);
  dialog.hidden = false;
  (card.querySelector('.btn:not([disabled])') || card.querySelector('.close')).focus();
}

function closeDialog() {
  if (dialog.hidden) return;
  dialog.hidden = true;
  dialog.replaceChildren();
  lastFocus?.focus?.({ preventScroll: true });
}

dialog.addEventListener('click', (e) => e.target === dialog && closeDialog());
dialog.addEventListener('keydown', (e) => {
  trapFocus(dialog, e);
  if (e.key === 'Escape') {
    e.stopPropagation();
    closeDialog();
  }
});

function openUnit(uid) {
  const u = model.unitsById[uid];
  const xp = state.xp[uid];
  const skills = document.querySelector(`#skills [data-unit="${uid}"] p`)?.textContent ?? u.role;
  const strong = model.world.provinces.flatMap((p) => (p.problem?.steps ?? []).filter((st) => st.counters[uid] === 3).map((st) => ({ p, st })));
  const canTrain = xp < C.RULES.maxXp && state.credits >= C.RULES.trainCost;
  openDialog([
    h('p', { class: 'kicker', text: `Skill · level ${xp} of ${C.RULES.maxXp}` }),
    h('h2', { id: 'dialog-title', style: 'display:flex;align-items:center;gap:12px' }, icon(u.glyph, 'ico ico-lg'), u.name),
    h('div', { style: 'margin-top:8px' }, chevrons(xp)),
    h('p', { style: 'color:var(--bone)', text: skills }),
    h('h3', { class: 'report-title', text: 'Strong against' }),
    strong.length
      ? h('ul', { class: 'points', style: 'margin-top:0' }, ...strong.map(({ p, st }) => h('li', null, h('b', { text: st.name }), ` · ${p.name}${state.owner[p.id] === 'player' ? ' (solved)' : ''}`)))
      : h('p', { text: 'A support skill. OK against many problems.' }),
    h('p', { text: `Each level makes this skill hit ${Math.round(SK.xpBonus * 100)}% harder in battle.` }),
    h('div', { class: 'modal-actions' },
      h('button', {
        class: 'btn btn-primary',
        disabled: !canTrain,
        onclick: () => {
          const next = C.train(state, uid);
          if (!next) return;
          state = next;
          save();
          sfx.play('select');
          hud.toast(`${u.name} trained · <b>-${C.RULES.trainCost}</b> credits`);
          renderAll();
          openUnit(uid);
        },
      }, icon('i-chevron'), h('span', { text: xp >= C.RULES.maxXp ? 'Max level' : `Train · ${C.RULES.trainCost} credits` }))),
  ]);
}

function openMenu() {
  openDialog([
    h('p', { class: 'kicker', text: 'Campaign' }),
    h('h2', { id: 'dialog-title', text: 'Menu' }),
    h('div', { class: 'menu-list' },
      h('button', { class: 'btn', onclick: () => { closeDialog(); hud.toggleObjectives(state, true); } }, icon('i-target'), h('span', { text: 'Objectives' })),
      h('button', { class: 'btn', onclick: () => openHelp() }, icon('i-help'), h('span', { text: 'How to play' })),
      h('a', { class: 'btn', href: '#dossier', onclick: closeDialog }, icon('i-book'), h('span', { text: 'Read as a page' })),
      h('button', { class: 'btn', onclick: () => { toggleSound(); openMenu(); } }, icon(prefs.sound ? 'i-sound' : 'i-mute'), h('span', { text: `Sound: ${prefs.sound ? 'on' : 'off'}` })),
      h('button', { class: 'btn', onclick: () => confirmNew(() => closeDialog()) }, icon('i-swords'), h('span', { text: 'New campaign' })),
      h('a', { class: 'btn btn-ghost', href: '#', onclick: (e) => { e.preventDefault(); closeDialog(); history.pushState(null, '', location.pathname); route(); } }, icon('i-back'), h('span', { text: 'Title screen' }))),
  ]);
}

function openHelp() {
  const key = (k, d) => [h('dt', null, ...k.map((x) => h('kbd', { text: x }))), h('dd', { text: d })];
  openDialog([
    h('p', { class: 'kicker', text: 'Field manual' }),
    h('h2', { id: 'dialog-title', text: 'How to play' }),
    h('ul', { class: 'points' },
      h('li', { text: 'Every place on the map is a real problem I solved. Tap one to read it. Nothing is locked.' }),
      h('li', { text: `Your flag moves ${C.RULES.mpPerTurn} roads per turn. Move next to a problem and hit "Solve this" to start a battle.` }),
      h('li', { text: `In battle, tap a skill to send a squad (costs ${SK.cost} supply). Each problem has 3 steps. Send skills tagged Strong for the current step.` }),
      h('li', { text: `Finish in under ${SK.perfect} seconds for Perfect, under ${SK.great} for Great. Skip resolves it for you.` }),
      h('li', { text: 'Solved places earn credits each turn. Spend them on extra moves and training.' }),
      h('li', { text: `Solve ${C.RULES.beaconRequirement} problems, then reach Contact to win. Solve all 8 for a full win.` })),
    h('dl', { class: 'keys' },
      ...key(['Tab'], 'Move between regions'),
      ...key(['Enter'], 'Open a region'),
      ...key(['E'], 'End turn'),
      ...key(['O'], 'Objectives'),
      ...key(['D'], 'Read as a page'),
      ...key(['+', '-'], 'Zoom'),
      ...key(['←', '→'], 'Pan the map'),
      ...key(['C'], 'Center on your banner'),
      ...key(['1-8'], 'Battle: send a skill'),
      ...key(['A', 'S'], 'Battle: auto, skip'),
      ...key(['Esc'], 'Close')),
  ]);
}

function confirmNew(after) {
  openDialog([
    h('p', { class: 'kicker', text: 'New campaign' }),
    h('h2', { id: 'dialog-title', text: 'Start over?' }),
    h('p', { text: `Your current campaign (turn ${state.turn}, ${C.claimedCount(model, state)} regions) will be replaced.` }),
    h('div', { class: 'modal-actions' },
      h('button', { class: 'btn btn-ghost', onclick: closeDialog }, h('span', { text: 'Cancel' })),
      h('button', {
        class: 'btn btn-primary',
        onclick: () => {
          state = C.newCampaign(model);
          prefs.tips = [];
          savePrefs();
          save();
          selected = null;
          lastVictory = null;
          panel.close();
          closeDialog();
          map.home();
          renderAll();
          after?.();
          tip('intro');
        },
      }, h('span', { text: 'New campaign' }))),
  ]);
}

function openVictory(type) {
  const perfect = Object.values(state.battles).filter((b) => b.grade === 'perfect').length;
  const contact = document.querySelector('#contact .contact-links')?.cloneNode(true);
  openDialog([
    h('div', { class: 'victory-card' },
      h('p', { class: 'kicker', text: 'Campaign' }),
      h('span', { class: 'grade', id: 'dialog-title', text: type === 'total' ? 'All solved' : 'You won' }),
      h('p', { class: 'rank', text: C.rankTitle(model, state) }),
      h('div', { class: 'victory-stats' },
        h('div', null, h('b', { text: String(state.turn) }), h('span', { text: 'Turns' })),
        h('div', null, h('b', { text: String(state.score) }), h('span', { text: 'Score' })),
        h('div', null, h('b', { text: `${C.claimedCount(model, state)}/${model.contested.length}` }), h('span', { text: 'Solved' })),
        h('div', null, h('b', { text: String(perfect) }), h('span', { text: 'Perfect' }))),
      h('p', { text: type === 'total' ? 'Every problem solved. Thanks for playing. If you want this kind of engineer on your team, get in touch.' : 'Thanks for playing. You can keep going and solve all 8.' }),
      contact,
      h('div', { class: 'modal-actions' },
        h('a', { class: 'btn', href: '#dossier', onclick: closeDialog }, icon('i-book'), h('span', { text: 'Read as a page' })),
        h('button', { class: 'btn btn-primary', onclick: closeDialog }, h('span', { text: type === 'total' ? 'Back to the map' : 'Keep playing' })))),
  ], { narrow: false });
}

// ---------- Top bar ----------
function toggleSound() {
  prefs.sound = !prefs.sound;
  sfx.setEnabled(prefs.sound);
  savePrefs();
  const b = document.getElementById('btn-sound');
  b.setAttribute('aria-pressed', String(prefs.sound));
  b.querySelector('use').setAttribute('href', prefs.sound ? '#i-sound' : '#i-mute');
  sfx.play('select');
  hud.toast(`Sound <b>${prefs.sound ? 'on' : 'off'}</b>`);
}

document.getElementById('btn-sound').addEventListener('click', toggleSound);
document.getElementById('btn-objectives').addEventListener('click', () => hud.toggleObjectives(state));
document.getElementById('btn-menu').addEventListener('click', openMenu);
document.getElementById('end-turn').addEventListener('click', endTurn);
document.getElementById('zoom-in').addEventListener('click', () => map.zoomBy(1.4));
document.getElementById('zoom-out').addEventListener('click', () => map.zoomBy(1 / 1.4));
document.getElementById('zoom-army').addEventListener('click', () => centerArmy());

function centerArmy() {
  const p = model.byId[state.army.at];
  map.flyTo(p.x, p.y, Math.max(map.cam.z, map.homeZoom()), 500);
}

if (prefs.sound) {
  // Browsers need a gesture before audio. Turn it on at the first one.
  const b = document.getElementById('btn-sound');
  b.setAttribute('aria-pressed', 'true');
  b.querySelector('use').setAttribute('href', '#i-sound');
  window.addEventListener('pointerdown', () => sfx.setEnabled(true), { once: true });
  window.addEventListener('keydown', () => sfx.setEnabled(true), { once: true });
}

// ---------- Keyboard ----------
window.addEventListener('keydown', (e) => {
  if (document.body.classList.contains('show-dossier') || app.dataset.view !== 'map') return;
  if (!dialog.hidden || !document.getElementById('battle').hidden) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  const pan = 80;
  if (k === 'Escape') {
    if (panel.isOpen) panel.close();
    else if (!document.getElementById('objectives').hidden) hud.toggleObjectives(state, false);
    else hud.advise(null);
  } else if (k === 'e' || k === 'E') endTurn();
  else if (k === 'o' || k === 'O') hud.toggleObjectives(state);
  else if (k === 'd' || k === 'D') go('dossier');
  else if (k === 's' || k === 'S') toggleSound();
  else if (k === 'c' || k === 'C') centerArmy();
  else if (k === '?') openHelp();
  else if (k === '+' || k === '=') map.zoomBy(1.3);
  else if (k === '-' || k === '_') map.zoomBy(1 / 1.3);
  else if (k.startsWith('Arrow') && !e.target.closest?.('.panel')) {
    e.preventDefault();
    map.panBy(k === 'ArrowLeft' ? -pan : k === 'ArrowRight' ? pan : 0, k === 'ArrowUp' ? -pan : k === 'ArrowDown' ? pan : 0);
  }
});

// ---------- Dossier nav highlight ----------
const navLinks = [...document.querySelectorAll('.dossier-nav a')];
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        navLinks.forEach((a) => a.classList.toggle('current', a.getAttribute('href') === `#${en.target.id}`));
      }
    },
    { rootMargin: '-40% 0px -55% 0px' },
  );
  document.querySelectorAll('.dossier .entry').forEach((s) => io.observe(s));
}

// ---------- Terrain ----------
async function loadTerrain() {
  const small = window.matchMedia('(max-width: 720px)').matches || (navigator.hardwareConcurrency || 4) <= 4;
  const area = { x0: -300, y0: -200, worldW: WORLD.size.w + 600, worldH: WORLD.size.h + 400 };
  const width = small ? 1320 : 1760;
  const params = { width, height: Math.round((width * area.worldH) / area.worldW), ...area, seed: WORLD.seed };
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./engine/terrain-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        resolve(e.data);
        worker.terminate();
      };
      worker.onerror = (e) => {
        worker.terminate();
        reject(e);
      };
      worker.postMessage(params);
    });
  } catch {
    const { renderTerrain } = await import('./engine/terrain.js');
    result = { width: params.width, height: params.height, data: renderTerrain(params) };
  }
  map.setTerrain(await makeTerrainUrl(result), area);
}

// ---------- Boot ----------
route();
renderAll();
loadTerrain();
document.fonts?.ready.then(() => map.fitPlates());
