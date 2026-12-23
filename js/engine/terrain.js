import { createNoise2D, fbm, mulberry32, smoothstep } from './rng.js';

const PALETTE = {
  sandLit: [236, 190, 128],
  sandShadow: [128, 84, 76],
  rockLit: [186, 118, 74],
  rockShadow: [58, 40, 56],
  saltLit: [238, 228, 206],
  saltShadow: [150, 146, 164],
  wadi: [150, 104, 78],
};

const mix = (a, b, t) => a + (b - a) * t;

// Height field for the desert. Returns height plus biome weights per pixel.
export function heightField({ width, height, worldW, worldH, seed, x0 = 0, y0 = 0 }) {
  const nBase = createNoise2D(seed);
  const nWx = createNoise2D(seed + 1);
  const nWy = createNoise2D(seed + 2);
  const nDir = createNoise2D(seed + 3);
  const nDune = createNoise2D(seed + 4);
  const nWadi = createNoise2D(seed + 5);
  const H = new Float32Array(width * height);
  const rockW = new Float32Array(width * height);
  const saltW = new Float32Array(width * height);
  const wadiW = new Float32Array(width * height);
  const sx = worldW / width;
  const sy = worldH / height;

  for (let py = 0; py < height; py++) {
    const wy = y0 + py * sy;
    for (let px = 0; px < width; px++) {
      const wx = x0 + px * sx;
      const i = py * width + px;
      const qx = wx / 470;
      const qy = wy / 470;
      const wpx = qx + 0.55 * fbm(nWx, qx * 0.8, qy * 0.8, 3);
      const wpy = qy + 0.55 * fbm(nWy, qx * 0.8 + 3.1, qy * 0.8 + 1.7, 3);
      const base = 0.5 + 0.55 * fbm(nBase, wpx, wpy, 5);

      const rock = smoothstep(0.6, 0.65, base);
      const salt = 1 - smoothstep(0.34, 0.39, base);

      const ang = 0.85 + 0.7 * nDir(wx / 1100, wy / 1100);
      const u = (wx * Math.cos(ang) + wy * Math.sin(ang)) / 30 + 2.6 * fbm(nDune, wx / 260, wy / 260, 3);
      const f = u - Math.floor(u);
      let prof = f < 0.74 ? f / 0.74 : (1 - f) / 0.26;
      prof = prof * prof * (3 - 2 * prof);
      const amp = smoothstep(-0.35, 0.45, nDune(wx / 340 + 9, wy / 340 + 4));
      const duneMask = (1 - rock) * (1 - salt);

      const w = Math.abs(fbm(nWadi, wx / 560, wy / 560, 4));
      const reach = smoothstep(0.05, 0.3, nWadi(wx / 900 + 20, wy / 900 + 20));
      const wadi = (1 - smoothstep(0.004, 0.03, w)) * reach * (1 - rock) * (1 - salt);

      // Mesas get terraced tops so they read as plateaus.
      const terrace = Math.floor(base * 16) / 16;
      const mesa = rock * (0.16 + 0.35 * (terrace - base) * 0.5);

      H[i] = base + mesa + duneMask * prof * 0.0075 * amp - wadi * 0.01;
      rockW[i] = rock;
      saltW[i] = salt;
      wadiW[i] = wadi;
    }
  }
  return { H, rockW, saltW, wadiW };
}

// x0/y0/worldW/worldH describe the world-space rectangle the image covers.
export function renderTerrain({ width, height, worldW, worldH, seed, x0 = 0, y0 = 0 }) {
  const { H, rockW, saltW, wadiW } = heightField({ width, height, worldW, worldH, seed, x0, y0 });
  const out = new Uint8ClampedArray(width * height * 4);
  const grain = mulberry32(seed + 6);
  const k = 520 * (width / worldW);
  let lx = -0.62;
  let ly = -0.68;
  let lz = 0.5;
  const ll = Math.hypot(lx, ly, lz);
  lx /= ll;
  ly /= ll;
  lz /= ll;
  const P = PALETTE;

  for (let y = 0; y < height; y++) {
    const y0 = y > 0 ? y - 1 : y;
    const y1 = y < height - 1 ? y + 1 : y;
    for (let x = 0; x < width; x++) {
      const x0 = x > 0 ? x - 1 : x;
      const x1 = x < width - 1 ? x + 1 : x;
      const i = y * width + x;
      const dx = (H[y * width + x1] - H[y * width + x0]) * k;
      const dy = (H[y1 * width + x] - H[y0 * width + x]) * k;
      const nl = Math.hypot(dx, dy, 1);
      let shade = (-dx * lx - dy * ly + lz) / nl;
      shade = 0.3 + 0.7 * Math.max(0, Math.min(1, shade));

      const rock = rockW[i];
      const salt = saltW[i];
      const sand = 1 - rock - salt * (1 - rock);
      const elev = Math.max(0, Math.min(1, (H[i] - 0.3) * 1.6));
      const lift = 0.82 + 0.26 * elev;
      const n = (grain() - 0.5) * 9;
      // Dusk: warm light in the south-west, cooling toward the north-east.
      const g = Math.max(0, Math.min(1, (x / width) * 0.6 + (1 - y / height) * 0.4));
      const dusk = [1.04 - 0.16 * g, 1.0 - 0.1 * g, 0.94 + 0.04 * g];
      const rgb = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const sandC = mix(P.sandShadow[c], P.sandLit[c], shade);
        const rockC = mix(P.rockShadow[c], P.rockLit[c], shade);
        const saltC = mix(P.saltShadow[c], P.saltLit[c], shade);
        let v = sandC * sand + rockC * rock + saltC * salt * (1 - rock);
        v = mix(v, P.wadi[c] * (0.75 + 0.35 * shade), wadiW[i] * 0.5);
        rgb[c] = v * lift * dusk[c] + n;
      }
      const o = i * 4;
      out[o] = rgb[0];
      out[o + 1] = rgb[1];
      out[o + 2] = rgb[2];
      out[o + 3] = 255;
    }
  }
  return out;
}
