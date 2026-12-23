import { reducedMotion } from './dom.js';

// Drifting sand for the title screen, wind streaks for the map.
export class Particles {
  constructor(canvas, mode = 'title') {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = mode;
    this.running = false;
    this.parts = [];
    this.frame = this.frame.bind(this);
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
      else if (this.wanted) this.start();
    });
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const r = this.canvas.getBoundingClientRect();
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const area = (this.w * this.h) / 10000;
    const count = this.mode === 'title' ? Math.min(220, area * 1.6) : Math.min(70, area * 0.35);
    this.parts = Array.from({ length: Math.round(count) }, () => this.spawn(true));
  }

  spawn(anywhere) {
    const title = this.mode === 'title';
    return {
      x: anywhere ? Math.random() * this.w : -20,
      y: Math.random() * this.h,
      v: (title ? 0.4 : 1.6) + Math.random() * (title ? 1.2 : 2.4),
      r: title ? 0.4 + Math.random() * 1.6 : 0.6 + Math.random() * 0.8,
      len: title ? 0 : 20 + Math.random() * 60,
      a: 0.15 + Math.random() * (title ? 0.55 : 0.3),
      ph: Math.random() * Math.PI * 2,
    };
  }

  start() {
    this.wanted = true;
    if (this.running || reducedMotion()) return;
    if (!this.parts.length) this.resize();
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  pause() {
    this.running = false;
  }

  stop() {
    this.wanted = false;
    this.running = false;
    this.ctx.clearRect(0, 0, this.w || 0, this.h || 0);
  }

  frame(now) {
    if (!this.running) return;
    const dt = Math.min(3, (now - this.last) / 16.7);
    this.last = now;
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    const title = this.mode === 'title';
    for (const p of this.parts) {
      p.ph += 0.02 * dt;
      p.x += p.v * dt;
      p.y += (Math.sin(p.ph) * 0.3 + (title ? 0.05 : 0.35)) * dt;
      if (p.x > this.w + 80 || p.y > this.h + 20) Object.assign(p, this.spawn(false));
      if (title) {
        ctx.fillStyle = `rgba(230, 196, 150, ${p.a})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const g = ctx.createLinearGradient(p.x - p.len, p.y - p.len * 0.2, p.x, p.y);
        g.addColorStop(0, 'rgba(240, 214, 170, 0)');
        g.addColorStop(1, `rgba(240, 214, 170, ${p.a})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = p.r;
        ctx.beginPath();
        ctx.moveTo(p.x - p.len, p.y - p.len * 0.2);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }
    requestAnimationFrame(this.frame);
  }
}
