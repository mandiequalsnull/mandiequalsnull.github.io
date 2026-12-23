import { h, icon, chevrons } from './dom.js';
import { RULES, claimedCount, income } from '../engine/campaign.js';

export class Hud {
  constructor({ model, onUnit, onAdvisorAction }) {
    this.model = model;
    this.onUnit = onUnit;
    this.onAdvisorAction = onAdvisorAction;
    this.el = {
      turn: document.getElementById('r-turn'),
      credits: document.getElementById('r-credits'),
      income: document.getElementById('r-income'),
      score: document.getElementById('r-score'),
      regions: document.getElementById('r-regions'),
      army: document.getElementById('army-bar'),
      objectives: document.getElementById('objectives'),
      advisor: document.getElementById('advisor'),
      toasts: document.getElementById('toasts'),
      banner: document.getElementById('turn-banner'),
      endTurn: document.getElementById('end-turn'),
      pips: document.getElementById('mp-pips'),
      live: document.getElementById('live'),
    };
    this.prev = {};
    this.queue = [];
  }

  render(state) {
    const { model } = this;
    const set = (key, el, value) => {
      if (this.prev[key] !== undefined && this.prev[key] !== value) {
        const li = el.closest('.res');
        li.classList.remove('bump');
        void li.offsetWidth;
        li.classList.add('bump');
      }
      this.prev[key] = value;
      el.textContent = value;
    };
    set('turn', this.el.turn, state.turn);
    set('credits', this.el.credits, state.credits);
    set('score', this.el.score, state.score);
    set('regions', this.el.regions, `${claimedCount(model, state)}/${model.contested.length}`);
    this.el.income.textContent = `+${income(model, state)}`;

    this.el.pips.replaceChildren(
      ...Array.from({ length: Math.max(state.army.mp, RULES.mpPerTurn) }, (_, i) => h('i', { class: i < state.army.mp ? '' : 'spent' })),
    );
    this.el.pips.setAttribute('aria-label', `${state.army.mp} movement left`);
    this.el.endTurn.classList.toggle('ready', state.army.mp === 0);
    this.renderArmy(state);
    if (!this.el.objectives.hidden) this.renderObjectives(state);
  }

  renderArmy(state) {
    const bar = this.el.army;
    bar.replaceChildren(
      h('div', { class: 'army-head' }, h('b', { text: 'Your skills' }), h('span', { text: 'Tap to train' })),
      ...this.model.units.map((u) => {
        const xp = state.xp[u.id];
        return h('button', {
          class: 'unit',
          'aria-label': `${u.name}, ${u.role}. Level ${xp} of ${RULES.maxXp}.`,
          title: `${u.name}: ${u.role}`,
          onclick: () => this.onUnit(u.id),
        }, icon(u.glyph), h('span', { class: 'unit-name', text: u.name }), chevrons(xp));
      }),
    );
  }

  toggleObjectives(state, force) {
    const el = this.el.objectives;
    const open = force ?? el.hidden;
    el.hidden = !open;
    document.getElementById('btn-objectives').setAttribute('aria-expanded', String(open));
    if (open) this.renderObjectives(state);
  }

  renderObjectives(state) {
    const { model } = this;
    const claimed = claimedCount(model, state);
    const total = model.contested.length;
    const req = RULES.beaconRequirement;
    const perfect = Object.values(state.battles).filter((b) => b.grade === 'perfect').length;
    const charted = model.world.provinces.filter((p) => p.kind === 'frontier').every((p) => state.owner[p.id] === 'player');
    const obj = (done, title, detail, pct) =>
      h('li', { class: `obj${done ? ' done' : ''}` },
        h('div', null, h('b', { text: title }), h('div', { text: detail }), pct !== undefined ? h('div', { class: 'bar' }, h('i', { style: `width:${Math.round(pct * 100)}%` })) : null));
    this.el.objectives.replaceChildren(
      h('h2', { text: 'Objectives' }),
      h('ul', { class: 'obj-list' },
        obj(claimed >= req, `Solve ${req} problems`, `${Math.min(claimed, req)} of ${req} solved`, Math.min(1, claimed / req)),
        obj(state.beacon, 'Reach Contact to win', state.beacon ? 'Done. Campaign won.' : 'Move to Contact after solving enough problems.'),
        obj(claimed === total, 'Solve all 8', `${claimed} of ${total} solved`, claimed / total),
        obj(perfect === total, 'Perfect on all 8', `${perfect} of ${total} perfect`, perfect / total),
        obj(charted, 'Visit Projects', charted ? 'Visited.' : 'Bottom-right of the map.'),
      ),
      h('p', { class: 'obj-foot', text: `Turn ${state.turn} · Score ${state.score}` }),
    );
  }

  advise(msg) {
    if (!msg) {
      this.el.advisor.hidden = true;
      this.current = null;
      return;
    }
    if (this.current?.id === msg.id) return;
    this.current = msg;
    const el = this.el.advisor;
    el.hidden = false;
    el.replaceChildren(
      h('div', { class: 'advisor-face', 'aria-hidden': 'true' }, icon('g-emblem')),
      h('div', null,
        h('h3', { text: msg.title || 'Advisor' }),
        h('p', { text: msg.text }),
        msg.actions?.length
          ? h('div', { class: 'advisor-actions' }, ...msg.actions.map((a) => h('button', { class: 'btn btn-small', onclick: () => this.onAdvisorAction(a.id) }, a.label)))
          : null),
      h('button', { class: 'icon-btn close', 'aria-label': 'Dismiss advisor', onclick: () => this.advise(null) }, icon('i-close')),
    );
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  toast(html) {
    const t = h('div', { class: 'toast' });
    t.innerHTML = html;
    this.el.toasts.append(t);
    setTimeout(() => t.remove(), 3300);
  }

  banner(title, sub) {
    const b = this.el.banner;
    b.replaceChildren(h('span', null, title, sub ? h('small', { text: sub }) : null));
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  announce(text) {
    this.el.live.textContent = '';
    setTimeout(() => (this.el.live.textContent = text), 50);
  }
}
