// Compares the drawing with the outline of every island and lake in shapes.json.
// Loaded by worker.js.
const POINTS = 72, SMALL = 32, REACH = 1.2, CLOSE_ENOUGH = .055;
let catalogue = null;

// Turns the text list of outlines into numbers and a small black-and-white picture of each.
function loadShapes(rows) {
  const n = rows.length, xy = new Float32Array(n * POINTS * 2), info = new Float64Array(n * 6), bits = new Uint32Array(n * SMALL), full = new Uint16Array(n);
  rows.forEach((s, i) => {
    const raw = atob(s.p), o = i * POINTS * 2;
    for (let k = 0; k < POINTS * 2; k++) xy[o + k] = raw.charCodeAt(k) / 127.5 - 1;
    let a = 0, cx = 0, cy = 0;
    for (let k = 0, j = POINTS - 1; k < POINTS; j = k++) {
      const x0 = xy[o + j * 2], y0 = xy[o + j * 2 + 1], x1 = xy[o + k * 2], y1 = xy[o + k * 2 + 1], c = x0 * y1 - x1 * y0;
      a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
    }
    a /= 2; if (Math.abs(a) < 1e-4) a = 1e-4;
    cx /= 6 * a; cy /= 6 * a; a = Math.abs(a);
    const r = Math.sqrt(a) * REACH;
    info.set([s.k, s.a, s.o, s.h, s.c, a], i * 6);
    let count = 0;
    for (let y = 0; y < SMALL; y++) {
      const xs = crossings(xy, o, cy + (1 - (y + .5) / SMALL * 2) * r);
      let word = 0;
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const from = Math.max(0, Math.ceil(((xs[q] - cx) / r + 1) * SMALL / 2 - .5));
        const to = Math.min(SMALL - 1, Math.floor(((xs[q + 1] - cx) / r + 1) * SMALL / 2 - .5));
        for (let x = from; x <= to; x++) { word |= 1 << x; count++; }
      }
      bits[i * SMALL + y] = word;
    }
    full[i] = count;
  });
  catalogue = { n, xy, info, bits, full };
}
function crossings(xy, o, y) {
  const xs = [];
  for (let k = 0, j = POINTS - 1; k < POINTS; j = k++) {
    const y0 = xy[o + j * 2 + 1], y1 = xy[o + k * 2 + 1];
    if ((y0 > y) !== (y1 > y)) { const x0 = xy[o + j * 2]; xs.push(x0 + (y - y0) / (y1 - y0) * (xy[o + k * 2] - x0)); }
  }
  return xs.sort((a, b) => a - b);
}
function ones(v) {
  v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// Is the drawing one closed shape? Tries black first, then white. Returns null if neither fits.
function soleShape(grid, G) {
  for (const ink of [1, 0]) {
    let edge = 0;
    for (let i = 0; i < G; i++) edge += (grid[i] === ink) + (grid[(G - 1) * G + i] === ink) + (grid[i * G] === ink) + (grid[i * G + G - 1] === ink);
    if (edge > 4) continue;
    const seen = new Uint8Array(G * G); let best = null, total = 0;
    for (let s = 0; s < seen.length; s++) if (grid[s] === ink && !seen[s]) {
      const q = [s]; seen[s] = 1;
      for (let h = 0; h < q.length; h++) {
        const i = q[h], x = i % G;
        for (const j of [x ? i - 1 : i, x < G - 1 ? i + 1 : i, i - G, i + G])
          if (j >= 0 && j < seen.length && grid[j] === ink && !seen[j]) { seen[j] = 1; q.push(j); }
      }
      total += q.length; if (!best || q.length > best.length) best = q;
    }
    if (best && best.length > 60 && best.length > total * .75) {
      const t = new Uint8Array(G * G); for (const i of best) t[i] = 1;
      return { t, ink };
    }
  }
  return null;
}
// Distance from every pixel to the outline of the drawing, in pixels.
function outlineDistance(t, G) {
  const d = new Float32Array(G * G).fill(1e4);
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const i = y * G + x;
    if ((x < G - 1 && t[i] !== t[i + 1]) || (y < G - 1 && t[i] !== t[i + G])) d[i] = 0;
  }
  const D = Math.SQRT2, low = (i, x, y, w) => { if (x >= 0 && x < G && y >= 0 && y < G) d[i] = Math.min(d[i], d[y * G + x] + w); };
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const i = y * G + x; low(i, x - 1, y, 1); low(i, x, y - 1, 1); low(i, x - 1, y - 1, D); low(i, x + 1, y - 1, D); }
  for (let y = G - 1; y >= 0; y--) for (let x = G - 1; x >= 0; x--) { const i = y * G + x; low(i, x + 1, y, 1); low(i, x, y + 1, 1); low(i, x + 1, y + 1, D); low(i, x - 1, y + 1, D); }
  return d;
}

// Measures how much of the drawn line has a real shoreline next to it.
// Both pictures are G x G grids of 0 and 1. ok marks the parts of the line that line up.
function lineUp(drawn, place, G) {
  let ink = 0; for (const v of drawn) ink += v;
  const root = Math.sqrt(4 * Math.min(ink, G * G - ink) / (G * G)), limit = CLOSE_ENOUGH * root * G / 2;
  const a = outlineDistance(drawn, G), b = outlineDistance(place, G), ok = new Uint8Array(G * G);
  let line = 0, hit = 0, shore = 0, used = 0;
  for (let i = 0; i < a.length; i++) {
    if (!a[i]) { line++; if (b[i] <= limit) { hit++; ok[i] = 1; } }
    if (!b[i]) { shore++; if (a[i] <= limit) used++; }
  }
  return { match: hit / (line || 1), used: used / (shore || 1), ok };
}
// Draws a matched outline into a grid of 0 and 1.
function fillOutline({ x, y }, G) {
  const g = new Uint8Array(G * G);
  for (let r = 0; r < G; r++) {
    const xs = [], v = r + .5;
    for (let k = 0, j = x.length - 1; k < x.length; j = k++)
      if ((y[j] > v) !== (y[k] > v)) xs.push(x[j] + (v - y[j]) / (y[k] - y[j]) * (x[k] - x[j]));
    xs.sort((p, q) => p - q);
    for (let q = 0; q + 1 < xs.length; q += 2)
      for (let c = Math.max(0, Math.ceil(xs[q] - .5)); c < G && c + .5 <= xs[q + 1]; c++) g[r * G + c] = 1;
  }
  return g;
}

function searchShapes({ grid, polarity, rotate, minHalf, maxHalf }, progress) {
  const G = 256, sole = soleShape(grid, G);
  if (!sole || !catalogue) return [];
  const { t, ink } = sole, dist = outlineDistance(t, G), { n, xy, info, bits, full } = catalogue;
  let area = 0, mx = 0, my = 0;
  for (let i = 0; i < t.length; i++) if (t[i]) { area++; mx += i % G; my += i / G | 0; }
  mx = (mx / area + .5) / G * 2 - 1; my = 1 - (my / area + .5) / G * 2; area *= 4 / (G * G);
  // Points along the drawn line, used to spot notches and corners that an outline misses.
  const line = []; for (let i = 0; i < dist.length; i++) if (!dist[i]) line.push(i);
  const marks = []; for (let k = 0; k < 120; k++) marks.push(line[Math.floor(k * line.length / 120)]);
  const inside = (sx, sy) => { const x = (sx + 1) * G / 2 | 0, y = (1 - sy) * G / 2 | 0; return sx > -1 && sy > -1 && x < G && y < G ? t[y * G + x] : 0; };

  // Rough pass: the drawing at 72 angles against every outline.
  const turns = rotate ? 72 : 1, stamps = [], root = Math.sqrt(area);
  for (let r = 0; r < turns; r++) {
    const a = r / turns * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), w = new Uint32Array(SMALL); let count = 0;
    for (let y = 0; y < SMALL; y++) for (let x = 0; x < SMALL; x++) {
      const e = ((x + .5) / SMALL * 2 - 1) * REACH * root, no = (1 - (y + .5) / SMALL * 2) * REACH * root;
      if (inside(mx + e * c - no * s, my + e * s + no * c)) { w[y] |= 1 << x; count++; }
    }
    stamps.push({ a, w, count });
  }
  const list = [];
  for (let i = 0; i < n; i++) {
    const kind = info[i * 6] ? 1 : -1, sign = ink ? kind : -kind;
    if (polarity && sign !== polarity) continue;
    const km = info[i * 6 + 3] * Math.sqrt(info[i * 6 + 5]) / root;
    if (km < minHalf || km > maxHalf) continue;
    let best = 0, turn = 0;
    for (const p of stamps) {
      let both = 0;
      for (let y = 0; y < SMALL; y++) both += ones(bits[i * SMALL + y] & p.w[y]);
      const s = both / (full[i] + p.count - both);
      if (s > best) { best = s; turn = p.a; }
    }
    list.push({ i, sign, turn, km, s: best - .15 * info[i * 6 + 4] });
  }
  list.sort((a, b) => b.s - a.s); list.length = Math.min(list.length, 500);

  // Close pass: slide, turn and resize each good one until the overlap stops growing.
  const M = 64, out = [];
  list.forEach((c, at) => {
    const o = c.i * POINTS * 2, h = info[c.i * 6 + 3], a = info[c.i * 6 + 5], cell = 2 / M, pe = [], pn = [];
    for (let y = 0; y < M; y++) {
      const v = 1 - (y + .5) * cell, xs = crossings(xy, o, v);
      for (let q = 0; q + 1 < xs.length; q += 2)
        for (let x = Math.ceil((xs[q] + 1) / cell - .5); (x + .5) * cell - 1 <= xs[q + 1]; x++) { pe.push((x + .5) * cell - 1); pn.push(v); }
    }
    const K = pe.length; if (K < 20) return;
    let ce = 0, cn = 0; for (let k = 0; k < K; k++) { ce += pe[k]; cn += pn[k]; } ce /= K; cn /= K;
    const own = K * cell * cell;
    // p: centre of the view relative to the shape, half width of the view, angle
    const H0 = Math.sqrt(own / area), c0 = Math.cos(c.turn), s0 = Math.sin(c.turn);
    let p = { e: ce - (mx * c0 + my * s0) * H0, n: cn - (my * c0 - mx * s0) * H0, H: H0, r: c.turn };
    const rate = q => {
      const cr = Math.cos(q.r) / q.H, sr = Math.sin(q.r) / q.H; let both = 0;
      for (let k = 0; k < K; k++) { const e = pe[k] - q.e, m = pn[k] - q.n; both += inside(e * cr - m * sr, e * sr + m * cr); }
      both *= cell * cell; q.both = both;
      return q.s = both / (own + area * q.H * q.H - both);
    };
    rate(p);
    for (let move = .06, loop = 0; move > .008 && loop < 40; loop++) {
      const m = move * p.H; let best = p;
      for (const f of [{ e: p.e + m }, { e: p.e - m }, { n: p.n + m }, { n: p.n - m }, { H: p.H * (1 + move) }, { H: p.H / (1 + move) }, ...(rotate ? [{ r: p.r + move }, { r: p.r - move }] : [])]) {
        const q = { ...p, ...f }; if (rate(q) > best.s) best = q;
      }
      if (best === p) move /= 2; else p = best;
    }
    // How far the outline strays from the drawn line, relative to the size of the shape.
    const cr = Math.cos(p.r) / p.H, sr = Math.sin(p.r) / p.H, stray = [], tx = [], ty = [];
    for (let k = 0; k < POINTS; k++) {
      const e = xy[o + k * 2] - p.e, m = xy[o + k * 2 + 1] - p.n;
      tx.push((e * cr - m * sr + 1) * G / 2); ty.push((1 - e * sr - m * cr) * G / 2);
      const x = Math.min(G - 1, Math.max(0, (e * cr - m * sr + 1) * G / 2 | 0)), y = Math.min(G - 1, Math.max(0, (1 - e * sr - m * cr) * G / 2 | 0));
      stray.push(dist[y * G + x] * 2 / G / root);
    }
    const missed = marks.map(i => {
      const x = i % G + 1, y = (i / G | 0) + 1; let low = 1e9;
      for (let k = 0, j = POINTS - 1; k < POINTS; j = k++) {
        const ux = tx[k] - tx[j], uy = ty[k] - ty[j], f = Math.min(1, Math.max(0, ((x - tx[j]) * ux + (y - ty[j]) * uy) / (ux * ux + uy * uy || 1)));
        low = Math.min(low, (x - tx[j] - f * ux) ** 2 + (y - ty[j] - f * uy) ** 2);
      }
      return Math.sqrt(low) * 2 / G / root;
    });
    // Share of the outline that lines up: within 5.5% of the drawing's size.
    // Shapes with big extra parts the drawing lacks are left out.
    const near = list => list.filter(v => v < CLOSE_ENOUGH).length / list.length;
    const match = near(missed);
    if (near(stray) < match - .12) return;
    // Same similarity measure as the region search, counting nearby land or water as mistakes.
    const F = 4 * p.H * p.H, A = own, T = area * p.H * p.H, extra = info[c.i * 6 + 4] * own;
    const P = Math.min(F * .95, A + extra), phi = (p.both * F - P * T) / Math.sqrt(P * (F - P) * T * (F - T));
    const lat = info[c.i * 6 + 1] * Math.PI / 180, lon = info[c.i * 6 + 2] * Math.PI / 180;
    const e = p.e * h / 6371, m = p.n * h / 6371, z = Math.sqrt(1 - e * e - m * m);
    out.push({
      shape: c.i,
      lat: Math.asin(z * Math.sin(lat) + m * Math.cos(lat)), lon: lon + Math.atan2(e, z * Math.cos(lat) - m * Math.sin(lat)),
      half: p.H * h, rot: p.r, sign: c.sign, score: phi, line: { x: tx, y: ty }, rank: match + phi / 1000, kind: info[c.i * 6] ? 'island' : 'lake'
    });
    if (at % 50 === 0) progress(at / list.length);
  });
  return out.sort((a, b) => b.rank - a.rank);
}
