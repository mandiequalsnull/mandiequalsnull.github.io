import { h, icon } from './dom.js';
import { RULES, planMarch, claimedCount } from '../engine/campaign.js';

const GLYPHS = {
  citadel: 'g-citadel', crystal: 'g-crystal', forge: 'g-forge', bridge: 'g-bridge', vault: 'g-vault',
  derrick: 'g-derrick', tower: 'g-tower', gates: 'g-gates', spiral: 'g-spiral', beacon: 'g-beacon', compass: 'g-compass',
};
const GRADE = { perfect: 'Perfect', great: 'Great', solved: 'Solved' };

export class Panel {
  constructor(el, { model, onOrder, onClose }) {
    this.el = el;
    this.model = model;
    this.onOrder = onOrder;
    this.onClose = onClose;
    this.id = null;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    });
  }

  get isOpen() {
    return !this.el.hidden;
  }

  open(id, state, { focus = false } = {}) {
    const same = this.id === id && this.isOpen;
    this.id = id;
    this.render(state, !same);
    this.el.hidden = false;
    if (focus) this.focusPrimary();
  }

  focusPrimary() {
    (this.el.querySelector('.orders .btn:not([disabled])') || this.el.querySelector('.close'))?.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.el.hidden = true;
    const id = this.id;
    this.id = null;
    this.onClose?.(id);
  }

  refresh(state) {
    if (this.isOpen && this.id) this.render(state, false);
  }

  render(state, resetScroll) {
    const p = this.model.byId[this.id];
    const owner = state.owner[p.id];
    const scroll = this.el.querySelector('.panel-body')?.scrollTop ?? 0;
    const statusText = owner === 'player' ? (p.kind === 'home' ? 'Home base' : p.kind === 'beacon' ? 'Reached' : p.kind === 'frontier' ? 'Visited' : 'Solved') : owner === 'enemy' ? 'Unsolved' : 'Not visited';

    const head = h('header', { class: `panel-head owner-${owner}` },
      h('div', { class: 'seal', 'aria-hidden': 'true' }, icon(GLYPHS[p.glyph])),
      h('div', null,
        h('p', { class: 'kicker', text: p.label }),
        h('h2', { id: 'panel-title', text: p.name }),
        h('span', { class: `status ${owner}`, text: statusText })),
      h('button', { class: 'icon-btn close', 'aria-label': 'Close panel', title: 'Close (Esc)', onclick: () => this.close() }, icon('i-close')),
    );

    const body = h('div', { class: 'panel-body' });
    const battle = state.battles[p.id];
    if (battle) body.append(h('p', { class: 'stamp' }, icon('i-renown'), `Solved · ${GRADE[battle.grade]}${battle.time ? ` · ${battle.time}s` : ''}`));
    if (p.kind === 'beacon' && state.beacon) body.append(h('p', { class: 'stamp' }, icon('g-beacon'), 'Campaign won'));
    body.append(h('p', { class: 'intel', text: p.intel }));

    if (p.problem) {
      body.append(
        h('section', { class: 'forces', 'aria-label': 'The problem' },
          h('h3', { text: `The problem · ${p.problem.title}` }),
          h('ol', null, ...p.problem.steps.map((r) => h('li', null, h('div', null, h('b', { text: r.name }), ' ', h('span', { text: r.detail })))))),
      );
    }

    const section = document.getElementById(p.section);
    if (section) {
      body.append(h('h3', { class: 'report-title', text: p.kind === 'contested' ? 'What I did' : p.kind === 'home' ? 'About me' : p.name }));
      const clone = h('div', { class: 'entry-clone' });
      for (const child of section.children) {
        const c = child.cloneNode(true);
        c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
        c.removeAttribute('id');
        clone.append(c);
      }
      if (p.kind === 'home') {
        const skills = document.getElementById('skills');
        if (skills) {
          clone.append(h('h3', { class: 'report-title', text: 'Skills' }));
          const roster = skills.querySelector('.roster').cloneNode(true);
          clone.append(roster);
        }
      }
      body.append(clone, h('a', { class: 'dossier-link', href: `#${p.section}` }, icon('i-book'), 'Open in the plain-text version'));
    }

    const hadFocus = this.el.contains(document.activeElement);
    this.el.replaceChildren(head, body, this.orders(state, p));
    if (!resetScroll) body.scrollTop = scroll;
    if (hadFocus) this.focusPrimary();
  }

  orders(state, p) {
    const wrap = h('div', { class: 'orders' });
    const owner = state.owner[p.id];
    const note = (t) => wrap.append(h('p', { class: 'orders-note', text: t }));
    const btn = (label, ico, order, cls = 'btn-primary', disabled = false) =>
      h('button', { class: `btn ${cls}`, disabled, onclick: () => this.onOrder(order, p.id) }, icon(ico), h('span', { text: label }));
    const claimed = claimedCount(this.model, state);
    const req = RULES.beaconRequirement;

    if (state.army.at === p.id) {
      if (p.kind === 'beacon' && !state.beacon) note(`Solve ${req} problems, then come back here to win (${claimed}/${req}).`);
      else note('You are here.');
      if (state.army.mp === 0) wrap.append(btn('End turn', 'i-turn', 'end-turn', ''));
      return wrap;
    }

    const plan = planMarch(this.model, state, p.id);
    if (!plan.path) {
      const names = plan.blockers.map((b) => this.model.byId[b].name);
      wrap.append(btn('Not reachable yet', 'i-close', 'none', '', true));
      note(names.length ? `Solve ${names.join(' or ')} first.` : 'No road leads here yet.');
      return wrap;
    }

    const inReach = plan.turnsAway === 0;
    const canForce = !inReach && !state.army.forced && plan.hops <= state.army.mp + 1 && state.credits >= RULES.extraMoveCost;

    if (plan.attack) {
      if (inReach) wrap.append(btn('Solve this', 'i-swords', 'attack', 'btn-enemy'));
      else wrap.append(btn(`Move toward it · ${plan.turnsAway} turn${plan.turnsAway > 1 ? 's' : ''}`, 'i-march', 'march', ''));
    } else if (p.kind === 'beacon' && !state.beacon) {
      const ready = claimed >= req;
      wrap.append(btn(ready ? (inReach ? 'Win the campaign' : 'Move to Contact') : 'Move here', ready ? 'g-beacon' : 'i-march', 'march', ready ? 'btn-primary' : ''));
      if (!ready) note(`Winning here needs ${req} problems solved (${claimed}/${req}).`);
    } else {
      wrap.append(btn(inReach ? 'Move here' : `Move · ${plan.turnsAway} turn${plan.turnsAway > 1 ? 's' : ''}`, 'i-march', 'march', inReach ? 'btn-primary' : ''));
    }
    if (canForce) wrap.append(btn(`Extra move now · ${RULES.extraMoveCost} credits`, 'i-ember', 'force', 'btn-ghost'));
    if (!inReach) note(state.army.mp === 0 ? 'No moves left this turn. End the turn to move again.' : `${plan.hops} roads away, ${state.army.mp} move${state.army.mp > 1 ? 's' : ''} left.`);
    return wrap;
  }
}
