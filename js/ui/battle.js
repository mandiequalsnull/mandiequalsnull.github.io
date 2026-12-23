import { h, icon, trapFocus, reducedMotion } from './dom.js';
import * as S from '../engine/skirmish.js';

const GRADE = { perfect: 'Perfect', great: 'Great', solved: 'Solved' };
const STARS = { perfect: 3, great: 2, solved: 1 };
const RATING = { strong: 'Strong', fair: 'OK', weak: 'Weak' };
const RATING_COLOR = { strong: '#8fe3a0', fair: '#e8c68e', weak: '#f3a3ae' };
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// Real-time battle: tap a skill to send a squad down a lane at the problem.
export class Battle {
  constructor(el, { model, sfx }) {
    this.el = el;
    this.model = model;
    this.sfx = sfx;
    this.frame = this.frame.bind(this);
    el.addEventListener('keydown', (e) => this.key(e));
  }

  open(provinceId, state) {
    this.id = provinceId;
    this.p = this.model.byId[provinceId];
    this.sk = S.createSkirmish({ steps: this.p.problem.steps, xp: state.xp });
    this.auto = false;
    this.fx = [];
    this.shake = 0;
    this.lastHitSound = 0;
    this.resultShown = false;
    this.shownStep = null;
    this.returnFocus = document.activeElement;
    this.el.hidden = false;
    this.render();
    this.el.querySelector('.deploy')?.focus();
    this.sfx.play('clash');
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    requestAnimationFrame(this.frame);
    return new Promise((resolve) => (this.resolve = resolve));
  }

  close(outcome) {
    this.running = false;
    this.ro?.disconnect();
    this.el.hidden = true;
    this.el.replaceChildren();
    this.returnFocus?.focus?.({ preventScroll: true });
    this.resolve?.(outcome);
    this.resolve = null;
  }

  key(e) {
    trapFocus(this.el, e);
    if (this.sk.done) {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        this.finish();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close(null);
    } else if (/^[1-8]$/.test(e.key)) {
      const u = this.model.units[Number(e.key) - 1];
      if (u) this.send(u.id);
    } else if (e.key === 'a' || e.key === 'A') {
      this.toggleAuto();
    } else if (e.key === 's' || e.key === 'S') {
      this.skip();
    }
  }

  // ---------- DOM ----------
  render() {
    const { p } = this;
    this.ui = {};
    const card = h('div', { class: 'modal-card hud-frame battle-card' });
    this.ui.clock = h('b', { text: '0:00' });
    const head = h('header', { class: 'battle-head' },
      h('div', null,
        h('p', { class: 'kicker', text: `Battle · ${p.name}` }),
        h('h2', { id: 'battle-title', text: p.problem.title })),
      h('div', { class: 'battle-clock', 'aria-label': 'Battle time' },
        this.ui.clock,
        h('small', { text: `Perfect under ${fmt(S.SK.perfect)}` })),
    );
    this.ui.steps = h('ol', { class: 'steps' }, ...p.problem.steps.map((st, i) => h('li', { dataset: { i } }, h('span', { text: String(i + 1) }), st.name)));
    this.ui.detail = h('p', { class: 'step-detail', 'aria-live': 'polite' });
    this.ui.canvas = h('canvas', { class: 'field', 'aria-hidden': 'true' });
    this.ui.callout = h('div', { class: 'field-callout', hidden: true });
    this.ui.fieldWrap = h('div', { class: 'field-wrap' }, this.ui.canvas, this.ui.callout);
    this.ui.supplyFill = h('i');
    this.ui.supplyText = h('b', { text: '' });
    this.ui.cards = this.model.units.map((u, i) => {
      const tag = h('span', { class: 'deploy-tag' });
      const btn = h('button', { class: 'deploy', onclick: () => this.send(u.id), dataset: { unit: u.id } },
        h('span', { class: 'deploy-key', text: String(i + 1) }),
        icon(u.glyph),
        h('span', { class: 'deploy-name', text: u.name }),
        tag);
      btn.style.setProperty('--unit', u.color);
      return { u, btn, tag };
    });
    this.ui.deploy = h('div', { class: 'deploy-bar' },
      h('div', { class: 'supply' },
        h('span', { class: 'supply-label' }, 'Supply ', this.ui.supplyText),
        h('div', { class: 'supply-bar' }, this.ui.supplyFill, ...Array.from({ length: S.SK.supplyMax / S.SK.cost | 0 }, (_, i) => h('span', { class: 'supply-tick', style: `left:${((i + 1) * S.SK.cost * 100) / S.SK.supplyMax}%` })))),
      h('div', { class: 'deploy-cards' }, ...this.ui.cards.map((c) => c.btn)));
    this.ui.autoBtn = h('button', { class: 'btn btn-small', 'aria-pressed': 'false', onclick: () => this.toggleAuto() }, icon('i-turn'), h('span', { text: 'Auto' }));
    this.ui.foot = h('div', { class: 'battle-foot' },
      h('p', { class: 'battle-tip', text: `Each squad costs ${S.SK.cost} supply. Strong skills hit 6x harder than weak ones. Keys 1-8 send, A auto, S skip.` }),
      h('div', { class: 'group' },
        h('button', { class: 'btn btn-ghost btn-small', onclick: () => this.close(null) }, h('span', { text: 'Retreat' })),
        this.ui.autoBtn,
        h('button', { class: 'btn btn-small', onclick: () => this.skip() }, h('span', { text: 'Skip' }))));
    card.append(head, this.ui.steps, this.ui.detail, this.ui.fieldWrap, this.ui.deploy, this.ui.foot);
    this.el.replaceChildren(card);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.ui.fieldWrap);
    this.resize();
    this.syncUi(true);
  }

  resize() {
    const c = this.ui.canvas;
    const r = this.ui.fieldWrap.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.W = r.width;
    this.H = r.height;
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    this.ctx = c.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  syncUi(force = false) {
    const { sk } = this;
    const stepIdx = Math.min(sk.step, sk.steps.length - 1);
    if (force || this.shownStep !== sk.step) {
      this.shownStep = sk.step;
      [...this.ui.steps.children].forEach((li, i) => li.className = i < sk.step ? 'done' : i === sk.step ? 'current' : '');
      const st = sk.steps[stepIdx];
      this.ui.detail.textContent = sk.done ? '' : `Step ${stepIdx + 1}: ${st.detail}`;
      for (const c of this.ui.cards) {
        const r = S.ratingFor(st, c.u.id);
        c.rating = r;
        c.tag.textContent = RATING[r];
        c.btn.dataset.rating = r;
        c.btn.setAttribute('aria-label', `${c.u.name}: ${RATING[r]} against ${st.name}. Costs ${S.SK.cost} supply.`);
      }
    }
    const supply = sk.supply;
    const can = S.canDeploy(sk);
    if (force || Math.abs(supply - (this.shownSupply ?? -1)) > 0.04) {
      this.shownSupply = supply;
      this.ui.supplyFill.style.width = `${(supply / S.SK.supplyMax) * 100}%`;
      this.ui.supplyText.textContent = `${Math.floor(supply)}/${S.SK.supplyMax}`;
    }
    if (force || can !== this.shownCan) {
      this.shownCan = can;
      for (const c of this.ui.cards) c.btn.classList.toggle('waiting', !can);
    }
    const sec = Math.floor(sk.t * 10);
    if (force || sec !== this.shownSec) {
      this.shownSec = sec;
      this.ui.clock.textContent = fmt(sk.t);
      this.ui.clock.className = sk.t <= S.SK.perfect ? 'perfect' : sk.t <= S.SK.great ? 'great' : 'late';
    }
  }

  // ---------- Actions ----------
  send(unitId) {
    if (this.sk.done) return;
    const c = this.ui.cards.find((x) => x.u.id === unitId);
    if (!S.deploy(this.sk, unitId)) {
      c?.btn.classList.remove('denied');
      void c?.btn.offsetWidth;
      c?.btn.classList.add('denied');
      this.sfx.play('error');
      return;
    }
    c?.btn.classList.remove('sent');
    void c?.btn.offsetWidth;
    c?.btn.classList.add('sent');
    this.sfx.play('select');
  }

  toggleAuto() {
    if (this.sk.done) return;
    this.auto = !this.auto;
    this.ui.autoBtn.setAttribute('aria-pressed', String(this.auto));
  }

  skip() {
    if (this.sk.done) return;
    const ids = this.model.units.map((u) => u.id);
    S.simulate(this.sk, (sk) => S.autoPick(sk, ids));
    this.fx = [];
    this.showResult();
  }

  // ---------- Loop ----------
  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.sk.done) {
      this.acc += dt;
      const ids = this.model.units.map((u) => u.id);
      while (this.acc >= 1 / 60 && !this.sk.done) {
        this.acc -= 1 / 60;
        if (this.auto) {
          const pick = S.autoPick(this.sk, ids);
          if (pick) this.send(pick);
        }
        S.step(this.sk, 1 / 60);
        this.consume();
      }
      this.syncUi();
    }
    this.draw(dt);
    requestAnimationFrame(this.frame);
  }

  consume() {
    const quiet = reducedMotion();
    for (const e of this.sk.events) {
      if (e.type === 'hit') {
        const y = this.laneY(e.lane);
        this.fx.push({ k: 'spark', x: this.objX - 34, y, c: RATING_COLOR[e.rating], life: 0.35, age: 0 });
        if (!quiet) this.fx.push({ k: 'num', x: this.objX - 30 + Math.random() * 30, y: y - 10, text: `-${Math.round(e.dmg)}`, c: RATING_COLOR[e.rating], big: e.rating === 'strong', life: 0.8, age: 0 });
        if (this.sk.t - this.lastHitSound > 0.12) {
          this.lastHitSound = this.sk.t;
          this.sfx.play('hit');
        }
      } else if (e.type === 'fire') {
        this.fx.push({ k: 'bolt', id: e.id, x: this.xOf(e.x), y: this.laneY(e.lane), life: S.SK.boltTime + 0.1, age: 0 });
      } else if (e.type === 'down') {
        this.fx.push({ k: 'puff', x: this.xOf(e.x), y: this.laneY(e.lane) + this.slotDy(e.slot), life: 0.5, age: 0 });
      } else if (e.type === 'spent') {
        this.fx.push({ k: 'ghost', x: this.xOf(S.SK.attackX), y: this.laneY(e.lane) + this.slotDy(e.slot), c: this.model.unitsById[e.unit].color, life: 0.6, age: 0 });
      } else if (e.type === 'deploy') {
        this.fx.push({ k: 'dust', x: this.baseX + 10, y: this.laneY(e.lane), life: 0.5, age: 0 });
      } else if (e.type === 'step') {
        if (!quiet) this.shake = 0.35;
        this.fx.push({ k: 'flash', life: 0.4, age: 0 });
        this.callout(`Fixed: ${e.win}`);
        this.sfx.play('clash');
      } else if (e.type === 'done') {
        this.showResult();
      }
    }
    this.sk.events.length = 0;
  }

  callout(text) {
    const c = this.ui.callout;
    c.textContent = text;
    c.hidden = false;
    c.classList.remove('show');
    void c.offsetWidth;
    c.classList.add('show');
    clearTimeout(this.calloutT);
    this.calloutT = setTimeout(() => (c.hidden = true), 2400);
  }

  // ---------- Drawing ----------
  get baseX() {
    return 44;
  }

  get objX() {
    return this.W - Math.max(70, Math.min(110, this.W * 0.12));
  }

  xOf(x) {
    return this.baseX + (x / 100) * (this.objX - 18 - this.baseX);
  }

  laneY(lane) {
    const top = this.H * 0.3;
    const bottom = this.H * 0.86;
    return top + (lane * (bottom - top)) / (S.SK.lanes - 1);
  }

  slotDy(slot) {
    return (slot - 1.5) * (this.H < 240 ? 5 : 7);
  }

  draw(dt) {
    const { ctx, W, H, sk } = this;
    if (!ctx) return;
    ctx.save();
    if (this.shake > 0) {
      this.shake -= dt;
      ctx.translate((Math.random() - 0.5) * 8 * this.shake, (Math.random() - 0.5) * 8 * this.shake);
    }
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#171a2c');
    g.addColorStop(0.35, '#2b2230');
    g.addColorStop(1, '#4a3326');
    ctx.fillStyle = g;
    ctx.fillRect(-10, -10, W + 20, H + 20);

    // distant dunes
    ctx.fillStyle = 'rgba(14,19,32,0.55)';
    ctx.beginPath();
    ctx.moveTo(0, H * 0.2);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H * 0.2 + Math.sin(x / 70) * 6 + Math.sin(x / 23) * 2);
    ctx.lineTo(W, 0);
    ctx.lineTo(0, 0);
    ctx.fill();

    // lanes
    ctx.setLineDash([2, 8]);
    ctx.strokeStyle = 'rgba(217,185,138,0.22)';
    ctx.lineWidth = 1.5;
    for (let l = 0; l < S.SK.lanes; l++) {
      const y = this.laneY(l) + 10;
      ctx.beginPath();
      ctx.moveTo(this.baseX, y);
      ctx.lineTo(this.objX - 30, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    this.drawBase();
    this.drawObjective();

    const tt = performance.now() / 1000;
    for (const s of sk.done ? [] : sk.soldiers) {
      const u = this.model.unitsById[s.unit];
      const attacking = s.x >= S.SK.attackX;
      let x = this.xOf(s.x) - (s.slot % 2) * 10;
      let y = this.laneY(s.lane) + this.slotDy(s.slot);
      if (attacking) x += Math.max(0, Math.sin(tt * 12 + s.id)) * 5;
      else y += Math.sin(tt * 14 + s.id) * 1.2;
      this.drawSoldier(x, y, u.color, attacking);
    }

    for (const f of this.fx) {
      f.age += dt;
      const k = f.age / f.life;
      ctx.globalAlpha = Math.max(0, 1 - k);
      if (f.k === 'spark') {
        ctx.strokeStyle = f.c;
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + f.age * 3;
          const r = 4 + k * 12;
          ctx.beginPath();
          ctx.moveTo(f.x + Math.cos(a) * r * 0.4, f.y + Math.sin(a) * r * 0.4);
          ctx.lineTo(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r);
          ctx.stroke();
        }
      } else if (f.k === 'num') {
        ctx.fillStyle = f.c;
        ctx.font = `700 ${f.big ? 15 : 12}px Rajdhani, sans-serif`;
        ctx.fillText(f.text, f.x, f.y - k * 22);
      } else if (f.k === 'bolt') {
        const target = sk.soldiers.find((s) => s.id === f.id);
        const tx = target ? this.xOf(target.x) : f.x;
        const ty = target ? this.laneY(target.lane) + this.slotDy(target.slot) : f.y;
        ctx.strokeStyle = '#ff6b81';
        ctx.lineWidth = 2.5;
        ctx.shadowColor = '#ff6b81';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.moveTo(this.objX - 10, H * 0.5 - 20);
        ctx.quadraticCurveTo((this.objX + tx) / 2, Math.min(ty, H * 0.5) - 40, tx, ty);
        ctx.stroke();
        ctx.shadowBlur = 0;
      } else if (f.k === 'puff') {
        ctx.strokeStyle = '#ff9aa8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 4 + k * 14, 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.k === 'ghost') {
        this.drawSoldier(f.x, f.y - k * 16, f.c, false);
      } else if (f.k === 'dust') {
        ctx.fillStyle = 'rgba(217,185,138,0.5)';
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 8, 6 + k * 18, 3 + k * 4, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (f.k === 'flash') {
        ctx.fillStyle = 'rgba(242,154,78,0.35)';
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalAlpha = 1;
    }
    this.fx = this.fx.filter((f) => f.age < f.life);
    ctx.restore();
  }

  drawSoldier(x, y, color, attacking) {
    const { ctx } = this;
    const r = this.H < 240 ? 7 : 9;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + r, r, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ede6d6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + r * 0.4, y + 2);
    ctx.lineTo(x + (attacking ? r * 2.2 : r * 1.5), y - (attacking ? 2 : r * 1.2));
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0e1320';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 0.85, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * 0.85, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.arc(x - r * 0.15, y - r * 0.3, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  drawBase() {
    const { ctx, H } = this;
    const x = this.baseX - 22;
    ctx.strokeStyle = '#ede6d6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, H * 0.88);
    ctx.lineTo(x, H * 0.22);
    ctx.stroke();
    ctx.fillStyle = '#e07a2e';
    ctx.beginPath();
    ctx.moveTo(x, H * 0.22);
    ctx.lineTo(x + 22, H * 0.25);
    ctx.lineTo(x + 17, H * 0.29);
    ctx.lineTo(x + 22, H * 0.33);
    ctx.lineTo(x, H * 0.31);
    ctx.fill();
  }

  drawObjective() {
    const { ctx, H, sk } = this;
    const x = this.objX;
    const cy = H * 0.58;
    const t = performance.now() / 1000;
    const pulse = 0.5 + 0.5 * Math.sin(t * 3);
    const hpFrac = sk.done ? 0 : Math.max(0, sk.hp) / S.SK.stepHp;
    const glow = ctx.createRadialGradient(x, cy, 4, x, cy, 70);
    glow.addColorStop(0, `rgba(224,88,110,${0.35 + pulse * 0.2})`);
    glow.addColorStop(1, 'rgba(224,88,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 80, cy - 90, 160, 180);

    // a cracked crystal: one shard per remaining step
    const shards = sk.steps.length - sk.step;
    for (let i = 0; i < sk.steps.length; i++) {
      const alive = i < shards;
      const ox = (i - (sk.steps.length - 1) / 2) * 16;
      const hgt = 46 + (i === 1 ? 18 : 0);
      ctx.fillStyle = alive ? (i === shards - 1 ? '#c43c55' : '#8d2238') : 'rgba(141,34,56,0.25)';
      ctx.strokeStyle = alive ? '#ff9aa8' : 'rgba(255,154,168,0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + ox, cy - hgt);
      ctx.lineTo(x + ox + 12, cy - 6);
      ctx.lineTo(x + ox, cy + 26);
      ctx.lineTo(x + ox - 12, cy - 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // hp bar for the current step
    const bw = Math.min(130, this.W * 0.2);
    const bx = x - bw / 2;
    const by = H * 0.1;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx, by, bw, 8);
    ctx.fillStyle = '#e0586e';
    ctx.fillRect(bx, by, bw * hpFrac, 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.strokeRect(bx, by, bw, 8);
    ctx.fillStyle = '#ffd9de';
    ctx.font = '700 11px Rajdhani, sans-serif';
    ctx.textAlign = 'center';
    const label = sk.done ? 'SOLVED' : `STEP ${sk.step + 1} OF ${sk.steps.length}`;
    ctx.fillText(label, x, by - 5);
    ctx.textAlign = 'start';
  }

  // ---------- Result ----------
  showResult() {
    if (this.resultShown) return;
    this.resultShown = true;
    this.auto = false;
    const { sk, p } = this;
    this.syncUi(true);
    [...this.ui.steps.children].forEach((li) => (li.className = 'done'));
    this.sfx.play('victory');
    const stars = h('div', { class: 'stars-row', 'aria-hidden': 'true' },
      ...[0, 1, 2].map((i) => h('span', { class: i < STARS[sk.grade] ? 'on' : '' }, icon('i-renown'))));
    const result = h('div', { class: 'battle-result', role: 'status' },
      stars,
      h('span', { class: `grade ${sk.grade}`, text: GRADE[sk.grade] }),
      h('p', { class: 'result-time', text: `Solved in ${fmt(sk.t)}${sk.t > S.SK.timeLimit - 0.01 ? ' (time ran out, fixed late)' : ''}` }),
      h('h3', { class: 'report-title', text: 'What I actually did' }),
      h('ul', { class: 'wins' }, ...p.problem.steps.map((st) => h('li', null, h('b', { text: `${st.name}: ` }), st.win))),
    );
    this.ui.deploy.replaceWith(result);
    this.ui.callout.hidden = true;
    const cont = h('button', { class: 'btn btn-primary', id: 'battle-continue', onclick: () => this.finish() }, h('span', { text: 'Continue' }));
    this.ui.foot.replaceChildren(
      h('p', { class: 'battle-tip', text: `${p.name} is solved. Skills you used gain a level.` }),
      h('div', { class: 'group' }, cont));
    this.ui.detail.textContent = '';
    cont.focus({ preventScroll: true });
    result.scrollIntoView?.({ block: 'nearest' });
  }

  finish() {
    if (!this.sk.done) return;
    this.close({ grade: this.sk.grade, used: [...this.sk.used], time: this.sk.t });
  }
}
