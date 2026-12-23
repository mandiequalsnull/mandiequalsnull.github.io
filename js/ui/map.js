import { s, h, animate, easeInOut } from './dom.js';
import { toPath, curvePoint, roadBetween } from '../engine/geometry.js';

const ARMY_OFFSET = [-36, -6];
const GLYPHS = {
  citadel: 'g-citadel', crystal: 'g-crystal', forge: 'g-forge', bridge: 'g-bridge', vault: 'g-vault',
  derrick: 'g-derrick', tower: 'g-tower', gates: 'g-gates', spiral: 'g-spiral', beacon: 'g-beacon', compass: 'g-compass',
};

export class MapView {
  constructor(svg, minimap, { model, geo, onSelect, onHover }) {
    this.svg = svg;
    this.minimap = minimap;
    this.model = model;
    this.world = model.world;
    this.geo = geo;
    this.onSelect = onSelect;
    this.onHover = onHover;
    this.W = this.world.size.w;
    this.H = this.world.size.h;
    this.cam = { x: this.W / 2, y: this.H / 2, z: 1 };
    this.pointers = new Map();
    this.els = {};
    this.armyPos = null;
    this.build();
    this.buildMinimap();
    this.bind();
    new ResizeObserver(() => this.resize()).observe(svg);
  }

  build() {
    const { svg, geo, world } = this;
    svg.replaceChildren();
    const landD = toPath(geo.land);
    svg.append(
      s('defs', null,
        s('clipPath', { id: 'land-clip' }, s('path', { d: landD })),
        s('pattern', { id: 'hatch', width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
          s('line', { x1: 0, y1: 0, x2: 0, y2: 9, stroke: 'rgba(237,230,214,0.13)', 'stroke-width': 2 })),
        s('filter', { id: 'soft', x: '-10%', y: '-10%', width: '120%', height: '120%' }, s('feGaussianBlur', { stdDeviation: 7 })),
        s('radialGradient', { id: 'ground', cx: '45%', cy: '55%', r: '70%' },
          s('stop', { offset: 0, 'stop-color': '#a9774a' }), s('stop', { offset: 1, 'stop-color': '#4a3040' })),
      ),
    );

    const pad = 400;
    svg.append(s('rect', { x: -pad, y: -pad, width: this.W + pad * 2, height: this.H + pad * 2, fill: 'url(#ground)' }));
    this.els.terrain = s('image', { class: 'terrain', x: 0, y: 0, width: this.W, height: this.H, preserveAspectRatio: 'none' });
    svg.append(this.els.terrain);

    const provinces = s('g', { 'clip-path': 'url(#land-clip)' });
    const hatch = s('g', { 'clip-path': 'url(#land-clip)' });
    this.els.prov = {};
    this.els.hatch = {};
    for (const p of world.provinces) {
      const d = toPath(geo.shapes[p.id]);
      const path = s('path', { class: 'prov', d, dataset: { id: p.id } });
      path.addEventListener('click', () => this.clicked(p.id));
      path.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.onHover(p.id));
      path.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.onHover(null));
      provinces.append(path);
      this.els.prov[p.id] = path;
      const hp = s('path', { class: 'prov-hatch', d, fill: 'url(#hatch)' });
      hatch.append(hp);
      this.els.hatch[p.id] = hp;
    }
    this.els.select = s('path', { class: 'prov-select', d: '' });
    const selectWrap = s('g', { 'clip-path': 'url(#land-clip)' }, this.els.select);
    svg.append(provinces, hatch, selectWrap);

    const outer = `M${-pad} ${-pad}H${this.W + pad}V${this.H + pad}H${-pad}Z`;
    svg.append(
      s('path', { class: 'coast-glow', d: landD, filter: 'url(#soft)' }),
      s('path', { class: 'deep', d: `${outer}${landD}`, 'fill-rule': 'evenodd' }),
      s('path', { class: 'coast', d: landD }),
    );

    const labels = s('g', { 'aria-hidden': 'true' });
    for (const l of world.labels) {
      labels.append(s('text', { class: `region-label${l.dim ? ' dim' : ''}`, x: l.x, y: l.y, 'text-anchor': 'middle', 'font-size': l.size, 'letter-spacing': l.spacing, text: l.text }));
    }
    svg.append(labels);

    const roads = s('g', { 'aria-hidden': 'true' });
    for (const c of Object.values(geo.roads)) {
      roads.append(s('path', { class: 'road', d: `M${c.a[0]} ${c.a[1]}Q${c.c[0]} ${c.c[1]} ${c.b[0]} ${c.b[1]}` }));
    }
    this.els.route = s('g', { 'aria-hidden': 'true' });
    svg.append(roads, this.els.route);

    const towns = s('g');
    this.els.town = {};
    for (const p of world.provinces) towns.append(this.buildSettlement(p));
    svg.append(towns);

    this.els.army = this.buildArmy();
    svg.append(this.els.army);
  }

  buildSettlement(p) {
    const g = s('g', {
      class: 'settlement', transform: `translate(${p.x} ${p.y}) scale(${this.uiScale ?? 1})`, tabindex: 0, role: 'button', dataset: { id: p.id },
    });
    const plate = s('g', { class: 'plate', transform: 'translate(0 34)' },
      s('rect', { x: -70, y: 0, width: 140, height: 40, rx: 2 }),
      s('text', { class: 'pname', x: 0, y: 18, 'text-anchor': 'middle', text: p.name }),
      s('text', { class: 'plabel', x: 0, y: 33, 'text-anchor': 'middle', text: p.label }),
    );
    const threat = s('g', { class: 'threat', transform: 'translate(0 -42)' },
      s('rect', { x: -60, y: -14, width: 120, height: 20, rx: 2 }),
      s('text', { x: 0, y: 0, 'text-anchor': 'middle', text: p.problem ? p.problem.title : '' }),
    );
    const stars = s('g', { class: 'stars', transform: 'translate(0 -34)' });
    g.append(
      s('circle', { class: 'halo', r: 31 }),
      s('circle', { class: 'ring', r: 28 }),
      s('circle', { class: 'badge', r: 22 }),
      s('use', { class: 'glyph', href: `#${GLYPHS[p.glyph]}`, x: -13, y: -13, width: 26, height: 26 }),
      plate,
      threat,
      stars,
    );
    g.addEventListener('click', (e) => {
      e.stopPropagation();
      this.clicked(p.id);
    });
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.onSelect(p.id, { keyboard: true });
      }
    });
    g.addEventListener('focus', () => this.onHover(p.id));
    g.addEventListener('blur', () => this.onHover(null));
    g.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && this.onHover(p.id));
    g.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.onHover(null));
    this.els.town[p.id] = { g, plate, threat, stars };
    return g;
  }

  // Size name plates to their text once fonts are in.
  fitPlates() {
    for (const { plate, threat } of Object.values(this.els.town)) {
      const [rect, name, label] = plate.children;
      const w = Math.max(name.getComputedTextLength(), label.getComputedTextLength()) + 26;
      if (w > 26) {
        rect.setAttribute('x', -w / 2);
        rect.setAttribute('width', w);
      }
      const [trect, ttext] = threat.children;
      const tw = ttext.getComputedTextLength() + 20;
      if (tw > 20) {
        trect.setAttribute('x', -tw / 2);
        trect.setAttribute('width', tw);
      }
    }
  }

  buildArmy() {
    const g = s('g', { class: 'army', 'aria-hidden': 'true' });
    this.els.pips = s('g', { transform: 'translate(0 22)' });
    g.append(
      s('ellipse', { cx: 2, cy: 4, rx: 16, ry: 6, fill: 'rgba(0,0,0,0.45)' }),
      s('circle', { class: 'pulse', r: 16 }),
      s('circle', { class: 'base', r: 12 }),
      s('line', { class: 'pole', x1: 0, y1: 0, x2: 0, y2: -58 }),
      s('g', { class: 'flag' },
        s('path', { d: 'M0 -58L34 -52 27 -44 34 -36 0 -40Z' }),
        s('path', { class: 'flag-emblem', d: 'M14 -54 19 -48 14 -42 9 -48Z' })),
      s('circle', { cx: 0, cy: -60, r: 3, fill: 'var(--bone)' }),
      this.els.pips,
    );
    return g;
  }

  buildMinimap() {
    const mm = this.minimap;
    if (!mm) return;
    mm.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
    mm.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    this.els.mmImage = s('image', { x: 0, y: 0, width: this.W, height: this.H, preserveAspectRatio: 'none' });
    mm.append(s('rect', { x: 0, y: 0, width: this.W, height: this.H, fill: '#6b4a3a' }), this.els.mmImage);
    const g = s('g', { 'clip-path': 'url(#land-clip)' });
    this.els.mmProv = {};
    for (const p of this.world.provinces) {
      const path = s('path', { d: toPath(this.geo.shapes[p.id], 0), class: 'prov', 'stroke-width': 6 });
      g.append(path);
      this.els.mmProv[p.id] = path;
    }
    mm.append(g, s('path', { d: `M-400 -400H${this.W + 400}V${this.H + 400}H-400Z${toPath(this.geo.land, 0)}`, 'fill-rule': 'evenodd', fill: '#0b1020', 'fill-opacity': 0.8 }));
    this.els.mmArmy = s('circle', { r: 26, fill: 'var(--spice-hi)', stroke: '#1a0f08', 'stroke-width': 8 });
    this.els.mmView = s('rect', { class: 'mm-view' });
    mm.append(this.els.mmArmy, this.els.mmView);
    const jump = (e) => {
      const r = mm.getBoundingClientRect();
      const scale = Math.max(r.width / this.W, r.height / this.H);
      const ox = (r.width - this.W * scale) / 2;
      const oy = (r.height - this.H * scale) / 2;
      this.cam.x = (e.clientX - r.left - ox) / scale;
      this.cam.y = (e.clientY - r.top - oy) / scale;
      this.apply();
    };
    mm.addEventListener('pointerdown', (e) => {
      mm.setPointerCapture(e.pointerId);
      jump(e);
      const move = (ev) => jump(ev);
      const up = () => {
        mm.removeEventListener('pointermove', move);
        mm.removeEventListener('pointerup', up);
      };
      mm.addEventListener('pointermove', move);
      mm.addEventListener('pointerup', up);
    });
  }

  setTerrain(url, { x0 = 0, y0 = 0, worldW = this.W, worldH = this.H } = {}) {
    const img = this.els.terrain;
    for (const el of [img, this.els.mmImage]) {
      if (!el) continue;
      el.setAttribute('x', x0);
      el.setAttribute('y', y0);
      el.setAttribute('width', worldW);
      el.setAttribute('height', worldH);
    }
    img.addEventListener('load', () => img.classList.add('ready'), { once: true });
    img.setAttribute('href', url);
    this.els.mmImage?.setAttribute('href', url);
    // Some engines skip the load event for blob images in SVG.
    setTimeout(() => img.classList.add('ready'), 400);
  }

  clicked(id) {
    if (this.suppressClick) return;
    this.onSelect(id, { keyboard: false });
  }

  // ---------- Camera ----------
  get isCompact() {
    return this.vw <= 720 || this.vh <= 500;
  }

  resize() {
    const r = this.svg.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const first = !this.vw;
    this.vw = r.width;
    this.vh = r.height;
    this.zFit = Math.min(this.vw / this.W, this.vh / this.H);
    this.zMin = this.zFit * 0.75;
    this.zMax = Math.max(2.4, this.zFit * 3);
    if (first) this.home(false);
    else this.apply();
  }

  // Screen space taken by the HUD, so "fit" means fit between the bars.
  get insets() {
    return this.isCompact ? { t: 64, b: 96, l: 0, r: 0 } : { t: 84, b: 132, l: 16, r: 72 };
  }

  homeZoom() {
    const { t, b, l, r } = this.insets;
    const fit = Math.min((this.vw - l - r) / this.W, (this.vh - t - b) / this.H);
    if (!this.isCompact) return fit;
    return this.vh > this.vw ? Math.max(fit, (this.vh - t - b) / this.H) : Math.max(fit, 0.5);
  }

  home(animated = true) {
    const z = this.homeZoom();
    const { t, b, l, r } = this.insets;
    let x = this.W / 2 - (l - r) / 2 / z;
    let y = this.H / 2 - (t - b) / 2 / z;
    if (this.isCompact && this.armyPos) {
      // Put the banner near the left third, vertically centered between the bars.
      const sx = this.vh > this.vw ? 120 : this.vw * 0.3;
      const sy = (t + this.vh - b) / 2;
      x = this.armyPos[0] - (sx - this.vw / 2) / z;
      y = this.vh > this.vw ? y : this.armyPos[1] - (sy - this.vh / 2) / z;
    }
    return this.flyTo(x, y, z, animated ? 600 : 0);
  }

  clamp() {
    const c = this.cam;
    c.z = Math.min(this.zMax, Math.max(this.zMin, c.z));
    c.x = Math.min(this.W, Math.max(0, c.x));
    c.y = Math.min(this.H, Math.max(0, c.y));
  }

  apply() {
    if (!this.vw) return;
    this.clamp();
    const { x, y, z } = this.cam;
    const w = this.vw / z;
    const h = this.vh / z;
    this.svg.setAttribute('viewBox', `${(x - w / 2).toFixed(2)} ${(y - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`);
    this.updateUiScale();
    if (this.els.mmView) {
      this.els.mmView.setAttribute('x', x - w / 2);
      this.els.mmView.setAttribute('y', y - h / 2);
      this.els.mmView.setAttribute('width', w);
      this.els.mmView.setAttribute('height', h);
    }
  }

  flyTo(x, y, z = this.cam.z, ms = 600) {
    const from = { ...this.cam };
    const tz = Math.min(this.zMax, Math.max(this.zMin, z));
    return animate(ms, (t) => {
      const e = easeInOut(t);
      this.cam.x = from.x + (x - from.x) * e;
      this.cam.y = from.y + (y - from.y) * e;
      this.cam.z = from.z + (tz - from.z) * e;
      this.apply();
    });
  }

  // Bring a province into view, leaving room for the side panel or bottom sheet.
  focusProvince(id, ms = 500) {
    const p = this.model.byId[id];
    const z = Math.max(this.cam.z, this.isCompact ? this.homeZoom() : this.zFit * 1.25);
    const sheet = this.isCompact && this.vw < 600;
    const side = sheet ? 0 : this.isCompact ? Math.min(420, this.vw * 0.55) : Math.min(460, this.vw * 0.4);
    const dx = side / 2 / z;
    // Bottom sheet covers ~64% of the height; center the region in what's left above it.
    const dy = sheet ? (this.vh / 2 - (this.insets.t + this.vh * 0.36) / 2) / z : 0;
    return this.flyTo(p.x + dx, p.y + dy, z, ms);
  }

  zoomAt(clientX, clientY, factor) {
    const r = this.svg.getBoundingClientRect();
    const sx = clientX - r.left - this.vw / 2;
    const sy = clientY - r.top - this.vh / 2;
    const wx = this.cam.x + sx / this.cam.z;
    const wy = this.cam.y + sy / this.cam.z;
    this.cam.z = Math.min(this.zMax, Math.max(this.zMin, this.cam.z * factor));
    this.cam.x = wx - sx / this.cam.z;
    this.cam.y = wy - sy / this.cam.z;
    this.apply();
  }

  zoomBy(factor) {
    const r = this.svg.getBoundingClientRect();
    this.zoomAt(r.left + this.vw / 2, r.top + this.vh / 2, factor);
  }

  panBy(dx, dy) {
    this.cam.x += dx / this.cam.z;
    this.cam.y += dy / this.cam.z;
    this.apply();
  }

  bind() {
    const svg = this.svg;
    let start = null;
    let pinch = null;
    svg.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) {
        start = { x: e.clientX, y: e.clientY, cx: this.cam.x, cy: this.cam.y, id: e.pointerId };
        this.dragged = false;
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.cam.z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        this.dragged = true;
        for (const id of this.pointers.keys()) svg.setPointerCapture?.(id);
      }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1 && start) {
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!this.dragged && Math.hypot(dx, dy) > 6) {
          this.dragged = true;
          svg.setPointerCapture?.(e.pointerId);
          svg.classList.add('dragging');
        }
        if (this.dragged) {
          this.cam.x = start.cx - dx / this.cam.z;
          this.cam.y = start.cy - dy / this.cam.z;
          this.apply();
        }
      } else if (this.pointers.size === 2 && pinch) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        this.panBy(pinch.mx - mx, pinch.my - my);
        pinch.mx = mx;
        pinch.my = my;
        this.zoomAt(mx, my, (pinch.z * (d / pinch.d)) / this.cam.z);
      }
    });
    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) pinch = null;
      if (this.pointers.size === 1) {
        const [[id, p]] = [...this.pointers.entries()];
        start = { x: p.x, y: p.y, cx: this.cam.x, cy: this.cam.y, id };
      }
      if (this.pointers.size === 0) {
        svg.classList.remove('dragging');
        if (this.dragged) {
          this.suppressClick = true;
          setTimeout(() => (this.suppressClick = false), 0);
        }
        start = null;
      }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const k = e.ctrlKey ? 0.012 : 0.0016;
        this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * k));
      },
      { passive: false },
    );
    svg.addEventListener('dblclick', (e) => {
      e.preventDefault();
      this.zoomAt(e.clientX, e.clientY, 1.6);
    });
  }

  // ---------- State rendering ----------
  render(state, { selected = null } = {}) {
    this.state = state;
    const seen = new Set(state.seen);
    for (const p of this.world.provinces) {
      const owner = state.owner[p.id];
      const fog = !seen.has(p.id);
      const cls = `prov owner-${owner}${fog ? ' fog' : ''}${p.id === this.hoverId ? ' hover' : ''}`;
      this.els.prov[p.id].setAttribute('class', cls);
      this.els.hatch[p.id].style.display = fog ? '' : 'none';
      this.els.mmProv[p.id]?.setAttribute('class', `prov owner-${owner}${fog ? ' fog' : ''}`);
      const t = this.els.town[p.id];
      t.g.setAttribute('class', `settlement owner-${owner}${selected === p.id ? ' selected' : ''}`);
      t.g.setAttribute('aria-label', `${p.name}, ${p.label}. ${this.statusText(p, state)}`);
      t.threat.style.display = owner === 'enemy' ? '' : 'none';
      const b = state.battles[p.id];
      t.stars.replaceChildren();
      if (b) {
        const n = b.grade === 'perfect' ? 3 : b.grade === 'great' ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * 14;
          t.stars.append(s('path', { class: 'claimed-star', d: `M${x} -7l2 4.3 4.7.5-3.5 3.1 1 4.6-4.2-2.4-4.2 2.4 1-4.6-3.5-3.1 4.7-.5Z` }));
        }
      }
    }
    const sel = selected ? toPath(this.geo.shapes[selected]) : '';
    this.els.select.setAttribute('d', sel);
    if (!this.animating) this.placeArmy(this.model.byId[state.army.at]);
    this.renderPips(state.army.mp);
  }

  statusText(p, state) {
    const owner = state.owner[p.id];
    if (state.army.at === p.id) return 'You are here.';
    if (owner === 'player') return p.kind === 'home' ? 'Home base.' : p.kind === 'beacon' ? 'Reached.' : p.kind === 'frontier' ? 'Visited.' : 'Solved.';
    if (owner === 'enemy') return `Unsolved: ${p.problem.title}.`;
    return 'Not visited yet.';
  }

  setHover(id) {
    this.hoverId = id;
    for (const [pid, el] of Object.entries(this.els.prov)) el.classList.toggle('hover', pid === id);
  }

  renderPips(mp) {
    const g = this.els.pips;
    g.replaceChildren();
    const total = Math.max(mp, 2);
    for (let i = 0; i < total; i++) {
      const x = (i - (total - 1) / 2) * 12;
      g.append(s('path', { class: `mp-pip${i < mp ? '' : ' spent'}`, d: `M${x} -5l5 5-5 5-5-5Z` }));
    }
  }

  placeArmy(p) {
    this.armyPos = [p.x, p.y];
    const k = this.uiScale ?? 1;
    this.setArmyAt(p.x + ARMY_OFFSET[0] * k, p.y + ARMY_OFFSET[1] * k);
  }

  // Keep map markers readable on screen: bigger when zoomed out, smaller when zoomed in.
  updateUiScale() {
    const k = Math.min(1.7, Math.max(0.7, 0.75 / this.cam.z));
    if (Math.abs(k - (this.uiScale ?? 0)) < 0.005) return;
    this.uiScale = k;
    for (const p of this.world.provinces) {
      this.els.town[p.id]?.g.setAttribute('transform', `translate(${p.x} ${p.y}) scale(${k.toFixed(3)})`);
    }
    if (!this.animating && this.armyPos) this.setArmyAt(this.armyPos[0] + ARMY_OFFSET[0] * k, this.armyPos[1] + ARMY_OFFSET[1] * k);
    else if (this.armyXY) this.setArmyAt(...this.armyXY);
    this.els.route?.querySelectorAll('.route-tag').forEach((t) => t.setAttribute('transform', `${t.dataset.base} scale(${k.toFixed(3)})`));
  }

  setArmyAt(x, y) {
    this.armyXY = [x, y];
    const k = this.uiScale ?? 1;
    this.els.army.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(3)})`);
    this.els.mmArmy?.setAttribute('cx', x);
    this.els.mmArmy?.setAttribute('cy', y);
  }

  async animateMarch(from, steps, onStep) {
    this.animating = true;
    let cur = from;
    for (const next of steps) {
      const road = roadBetween(this.geo, cur, next);
      onStep?.(next);
      if (road) {
        await animate(620, (t) => {
          const e = easeInOut(t);
          const [x, y] = curvePoint(road.curve, road.reverse ? 1 - e : e);
          const k = this.uiScale ?? 1;
          this.setArmyAt(x + ARMY_OFFSET[0] * k, y + ARMY_OFFSET[1] * k);
        });
      }
      cur = next;
      this.armyPos = [this.model.byId[cur].x, this.model.byId[cur].y];
    }
    this.animating = false;
    this.placeArmy(this.model.byId[cur]);
  }

  // Route preview: solid this turn, dashed for later turns, red for the attack hop.
  showRoute(plan, mp) {
    const g = this.els.route;
    g.replaceChildren();
    if (!plan || !plan.path || plan.path.length < 2) return;
    const hops = plan.path.length - 1;
    let end = null;
    for (let i = 0; i < hops; i++) {
      const road = roadBetween(this.geo, plan.path[i], plan.path[i + 1]);
      if (!road) continue;
      const { a, b, c } = road.curve;
      const [p0, p1] = road.reverse ? [b, a] : [a, b];
      const isAttack = plan.attack && i === hops - 1;
      const cls = isAttack && i < mp ? 'attack' : i < mp ? 'now' : 'later';
      g.append(s('path', { class: `route ${cls}`, d: `M${p0[0]} ${p0[1]}Q${c[0]} ${c[1]} ${p1[0]} ${p1[1]}` }));
      end = p1;
    }
    if (end) {
      const text = plan.turnsAway === 0 ? (plan.attack ? 'Attack' : 'This turn') : `${plan.turnsAway} turn${plan.turnsAway > 1 ? 's' : ''}`;
      const w = text.length * 8.5 + 18;
      const base = `translate(${end[0] + 36 * (this.uiScale ?? 1)} ${end[1] + 2})`;
      g.append(
        s('g', { class: 'route-tag', transform: `${base} scale(${(this.uiScale ?? 1).toFixed(3)})`, dataset: { base } },
          s('rect', { x: 0, y: -14, width: w, height: 22, rx: 2 }),
          s('text', { x: 9, y: 2, text })),
      );
    }
  }

  clearRoute() {
    this.els.route.replaceChildren();
  }

  focusSettlement(id) {
    this.els.town[id]?.g.focus({ preventScroll: true });
  }
}

export function makeTerrainUrl({ width, height, data }) {
  const canvas = h('canvas', { width, height });
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(data, width, height), 0, 0);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(URL.createObjectURL(b)), 'image/jpeg', 0.9));
}

