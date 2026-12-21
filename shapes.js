// Compares the drawing with the outlines of islands and lakes in shapes-0.json to shapes-6.json.
// Loaded by worker.js.
const POINTS = 144, REACH = 1.2, CLOSE_ENOUGH = .055;
const catalogues = {}; // part number -> its outlines, once loaded

// Unpacks one part. The numbers are stored one kind after another to keep the file small.
function unpackShapes(text) {
  const raw = atob(text), b = new Uint8Array(raw.length);
  for (let i = 0; i < b.length; i++) b[i] = raw.charCodeAt(i);
  const n = new Uint32Array(b.buffer, 0, 1)[0];
  const lat = new Int32Array(b.buffer, 4, n), lon = new Int32Array(b.buffer, 4 + 4 * n, n), half = new Float32Array(b.buffer, 4 + 8 * n, n);
  const island = b.subarray(4 + 12 * n, 4 + 13 * n), count = b.subarray(4 + 13 * n, 4 + 14 * n), points = b.subarray(4 + 14 * n);
  const start = new Uint32Array(n), area = new Float32Array(n), cx = new Float32Array(n), cy = new Float32Array(n), wind = new Int8Array(n), bits = new Uint32Array(n * 8), full = new Uint8Array(n);
  for (let i = 0, at = 0; i < n; i++) {
    start[i] = at;
    let a = 0, x = 0, y = 0, x0 = points[at + count[i] * 2 - 2] / 127.5 - 1, y0 = points[at + count[i] * 2 - 1] / 127.5 - 1;
    for (let k = 0; k < count[i]; k++) {
      const x1 = points[at + k * 2] / 127.5 - 1, y1 = points[at + k * 2 + 1] / 127.5 - 1, c = x0 * y1 - x1 * y0;
      a += c; x += (x0 + x1) * c; y += (y0 + y1) * c; x0 = x1; y0 = y1;
    }
    a /= 2; if (Math.abs(a) < 1e-4) a = 1e-4;
    cx[i] = x / (6 * a); cy[i] = y / (6 * a); area[i] = Math.abs(a); wind[i] = a > 0 ? 1 : -1; // which way round the points run
    at += count[i] * 2;
  }
  const cat = { n, lat, lon, half, island, count, points, start, area, cx, cy, wind, bits, full };
  const small = new Uint32Array(16);
  for (let i = 0; i < n; i++) {
    full[i] = picture(cat, i, 16, small);
    for (let y = 0; y < 16; y++) bits[i * 8 + (y >> 1)] |= small[y] << ((y & 1) * 16);
  }
  return cat;
}
// Where an outline crosses a horizontal line.
function rowCrossings(cat, i, y) {
  const { points, start, count } = cat, s = start[i], n = count[i], v = (y + 1) * 127.5, xs = [];
  let px = points[s + n * 2 - 2], py = points[s + n * 2 - 1];
  for (let k = 0; k < n; k++) {
    const x = points[s + k * 2], q = points[s + k * 2 + 1];
    if ((py > v) !== (q > v)) xs.push((px + (v - py) / (q - py) * (x - px)) / 127.5 - 1);
    px = x; py = q;
  }
  return xs.length > 2 ? xs.sort((a, b) => a - b) : xs[0] > xs[1] ? [xs[1], xs[0]] : xs;
}
// A size x size black and white picture of an outline, one number per row.
function picture(cat, i, size, out) {
  const r = Math.sqrt(cat.area[i]) * REACH, cx = cat.cx[i], cy = cat.cy[i]; let count = 0;
  for (let y = 0; y < size; y++) {
    const xs = rowCrossings(cat, i, cy + (1 - (y + .5) / size * 2) * r); let word = 0;
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const from = Math.max(0, Math.ceil(((xs[q] - cx) / r + 1) * size / 2 - .5)), to = Math.min(size - 1, Math.floor(((xs[q + 1] - cx) / r + 1) * size / 2 - .5));
      for (let x = from; x <= to; x++) { word |= 1 << x; count++; }
    }
    out[y] = word;
  }
  return size === 16 ? Math.min(255, count) : count;
}
// Evenly spaced points along an outline.
function evenPoints(cat, i, out) {
  const { points, start, count } = cat, s = start[i], n = count[i], x = k => points[s + (k % n) * 2] / 127.5 - 1, y = k => points[s + (k % n) * 2 + 1] / 127.5 - 1;
  let total = 0; for (let k = 0; k < n; k++) total += Math.hypot(x(k + 1) - x(k), y(k + 1) - y(k));
  let k = 0, run = 0, len = Math.hypot(x(1) - x(0), y(1) - y(0));
  for (let p = 0; p < POINTS; p++) {
    const goal = p / POINTS * total;
    while (run + len < goal && k < n - 1) { run += len; k++; len = Math.hypot(x(k + 1) - x(k), y(k + 1) - y(k)); }
    const f = len ? Math.min(1, (goal - run) / len) : 0;
    out[p * 2] = x(k) + (x(k + 1) - x(k)) * f; out[p * 2 + 1] = y(k) + (y(k + 1) - y(k)) * f;
  }
}
function ones(v) {
  v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

// The separate black pieces of the drawing, biggest first. Tiny ones are ignored.
function piecesOf(grid, G) {
  const seen = new Uint8Array(G * G), all = [];
  for (let s = 0; s < seen.length; s++) if (grid[s] && !seen[s]) {
    const q = [s]; seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % G;
      for (const j of [x ? i - 1 : i, x < G - 1 ? i + 1 : i, i - G, i + G])
        if (j >= 0 && j < seen.length && grid[j] && !seen[j]) { seen[j] = 1; q.push(j); }
    }
    all.push(q);
  }
  all.sort((a, b) => b.length - a.length);
  return all.filter(q => q.length > 60 && q.length > all[0].length * .06).map(q => { const t = new Uint8Array(G * G); for (const i of q) t[i] = 1; return t; });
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
// info comes from prepareLine. Every separate piece of the drawing is scored by itself.
function lineUp(drawn, place, G, info) {
  const b = outlineDistance(place, G), { dist: a, limit, owner, weights, lineWeight, cellWeight } = info, ok = new Uint8Array(G * G), n = weights.length;
  const line = new Float64Array(n), hit = new Float64Array(n), both = new Float64Array(n), either = new Float64Array(n);
  let shore = 0, used = 0;
  for (let i = 0; i < a.length; i++) {
    const cell = Math.floor((i / G | 0) * CELLS / G) * CELLS + Math.floor(i % G * CELLS / G), p = owner[cell], w = cellWeight[cell];
    if (!a[i]) { line[p] += lineWeight[i]; if (b[i] <= limit) { hit[p] += lineWeight[i]; ok[i] = 1; } }
    if (!b[i]) { shore++; if (a[i] <= limit) used++; }
    both[p] += (drawn[i] & place[i]) * w; either[p] += (drawn[i] | place[i]) * w;
  }
  let match = 0, outline = 0, area = 0;
  for (let p = 0; p < n; p++) {
    const o = hit[p] / (line[p] || 1), r = both[p] / (either[p] || 1);
    match += weights[p] * Math.sqrt(o * r); outline += weights[p] * o; area += weights[p] * r;
  }
  return { match, outline, area, used: used / (shore || 1), ok };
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

// Finds outlines that look like one piece (t) of the drawing.
function searchShapes({ polarity, rotate, minHalf, maxHalf, several }, t, cat, progress, contender) {
  const G = 256, ink = 1, dist = outlineDistance(t, G), info = prepareLine(t, G);
  let area = 0, mx = 0, my = 0;
  for (let i = 0; i < t.length; i++) if (t[i]) { area++; mx += i % G; my += i / G | 0; }
  mx = (mx / area + .5) / G * 2 - 1; my = 1 - (my / area + .5) / G * 2; area *= 4 / (G * G);
  // Points along the drawn line, used to measure how much of it lines up.
  const line = []; for (let i = 0; i < dist.length; i++) if (!dist[i]) line.push(i);
  const marks = []; for (let k = 0; k < 120; k++) marks.push(line[Math.floor(k * line.length / 120)]);
  const heavy = marks.map(i => info.lineWeight[i]), heavySum = heavy.reduce((a, b) => a + b, 0), toInkX = marks.map(i => info.sideX[i]), toInkY = marks.map(i => info.sideY[i]), loose = marks.map(i => info.corner[i]);
  const inside = (sx, sy) => { const x = (sx + 1) * G / 2 | 0, y = (1 - sy) * G / 2 | 0; return sx > -1 && sy > -1 && x < G && y < G ? t[y * G + x] : 0; };
  const root = Math.sqrt(area);

  // The gaps that make the shape recognisable: background deep inside its overall outline.
  const gapAt = (sx, sy) => { const x = (sx + 1) * CELLS / 2 | 0, y = (1 - sy) * CELLS / 2 | 0; return sx > -1 && sy > -1 && x < CELLS && y < CELLS && info.gap[y * CELLS + x] > .3 && !inside(sx, sy) ? 1 : 0; };
  // The drawing turned to many angles, as small pictures.
  function stampsAt(size, turns) {
    const all = [];
    for (let r = 0; r < turns; r++) {
      const a = r / turns * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), w = new Uint32Array(size), g = new Uint32Array(size); let count = 0, gaps = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const e = ((x + .5) / size * 2 - 1) * REACH * root, no = (1 - (y + .5) / size * 2) * REACH * root, u = mx + e * c - no * s, v = my + e * s + no * c;
        if (inside(u, v)) { w[y] |= 1 << x; count++; } else if (gapAt(u, v)) { g[y] |= 1 << x; gaps++; }
      }
      all.push({ a, w, count, g, gaps });
    }
    return all;
  }
  // First look: every outline as a 16 x 16 picture.
  const rough = stampsAt(16, rotate ? 36 : 1), R16 = rough.length, packed = new Uint32Array(R16 * 8), holes = new Uint32Array(R16 * 8), counts = rough.map(p => p.count), gapCounts = rough.map(p => p.gaps);
  rough.forEach((p, r) => { for (let y = 0; y < 16; y++) { packed[r * 8 + (y >> 1)] |= p.w[y] << ((y & 1) * 16); holes[r * 8 + (y >> 1)] |= p.g[y] << ((y & 1) * 16); } });
  const { n, bits, full, half, island } = cat, scores = new Uint8Array(n), tally = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const kind = island[i] ? 1 : -1, sign = ink ? kind : -kind, km = half[i] * Math.sqrt(cat.area[i]) / root;
    if ((polarity && sign !== polarity) || km < minHalf || km > maxHalf) continue;
    let best = 0;
    for (let r = 0; r < R16; r++) {
      let both = 0, lost = 0; const at = r * 8, b = i * 8;
      for (let y = 0; y < 8; y++) { both += ones(bits[b + y] & packed[at + y]); if (gapCounts[r]) lost += ones(bits[b + y] & holes[at + y]); }
      const s = both / (full[i] + counts[r] - both) - (lost ? .25 * lost / gapCounts[r] : 0); if (s > best) best = s;
    }
    tally[scores[i] = Math.max(1, best * 255)]++;
  }
  let floor = 255; for (let sum = 0; floor > 1 && sum + tally[floor] < 14000; floor--) sum += tally[floor];

  // Second look: the best few thousand as 32 x 32 pictures.
  const fine = stampsAt(32, rotate ? 72 : 1), w = new Uint32Array(32), list = [];
  for (let i = 0; i < n; i++) if (scores[i] >= floor && scores[i]) {
    const size = picture(cat, i, 32, w); let best = 0, turn = 0;
    for (const p of fine) {
      let both = 0, lost = 0; for (let y = 0; y < 32; y++) { both += ones(w[y] & p.w[y]); if (p.gaps) lost += ones(w[y] & p.g[y]); }
      const s = both / (size + p.count - both) - (lost ? .25 * lost / p.gaps : 0); if (s > best) { best = s; turn = p.a; }
    }
    const kind = island[i] ? 1 : -1;
    list.push({ i, sign: ink ? kind : -kind, turn, s: best });
  }
  progress(.25);
  list.sort((a, b) => b.s - a.s); list.length = Math.min(list.length, 3500);

  const M = 24, cell = 2 / M, limit = CLOSE_ENOUGH * root;
  // A pose p says where the view sits on the shape: centre e, n, half width H and angle r.
  function climb(p, rate, move, stop, loops) {
    rate(p);
    for (let loop = 0; move > stop && loop < loops; loop++) {
      const m = move * p.H; let best = p;
      const tries = [{ e: p.e + m }, { e: p.e - m }, { n: p.n + m }, { n: p.n - m }, { H: p.H * (1 + move) }, { H: p.H / (1 + move) }];
      if (rotate) tries.push({ r: p.r + move }, { r: p.r - move });
      for (const f of tries) { const q = { ...p, ...f }; if (rate(q) > best.s) best = q; }
      if (best === p) move /= 2; else p = best;
    }
    return p;
  }
  // Moves an outline into the drawing, in pixels.
  const tx = new Float32Array(POINTS), ty = new Float32Array(POINTS);
  function place(xy, p) {
    const cr = Math.cos(p.r) / p.H, sr = Math.sin(p.r) / p.H;
    for (let k = 0; k < POINTS; k++) {
      const e = xy[k * 2] - p.e, m = xy[k * 2 + 1] - p.n;
      tx[k] = (e * cr - m * sr + 1) * G / 2; ty[k] = (1 - e * sr - m * cr) * G / 2;
    }
  }
  const markX = marks.map(i => i % G + 1), markY = marks.map(i => (i / G | 0) + 1), near2 = (limit * G / 2) ** 2;
  // Share of the drawn line with the outline beside it, less a penalty for outline the drawing lacks.
  function lines(o, p, wind) {
    place(o, p);
    let hit = 0, used = 0;
    for (let q = 0; q < markX.length; q++) {
      const x = markX[q], y = markY[q];
      for (let k = 0, j = POINTS - 1; k < POINTS; j = k++) {
        const ux = tx[k] - tx[j], uy = ty[k] - ty[j], vx = x - tx[j], vy = y - ty[j];
        const f = Math.min(1, Math.max(0, (vx * ux + vy * uy) / (ux * ux + uy * uy || 1)));
        if ((vx - f * ux) ** 2 + (vy - f * uy) ** 2 > near2) continue;
        // The shore must also run the same way, with the shape on the same side.
        if ((toInkX[q] * uy - toInkY[q] * ux) * wind < (.45 - loose[q]) * Math.sqrt(ux * ux + uy * uy)) continue;
        hit += heavy[q]; break;
      }
    }
    for (let k = 0; k < POINTS; k++) {
      const x = tx[k] | 0, y = ty[k] | 0;
      if (x >= 0 && y >= 0 && x < G && y < G && dist[y * G + x] * 2 / G <= limit) used++;
    }
    p.match = hit / heavySum; p.used = used / POINTS;
    return p.match - Math.max(0, p.match - .06 - p.used);
  }

  // Close pass: grow the overlap of every good candidate, then see how well its line fits.
  let good = [];
  for (let at = 0; at < list.length; at++) {
    const c = list[at], pe = [], pn = [];
    for (let y = 0; y < M; y++) {
      const v = 1 - (y + .5) * cell, xs = rowCrossings(cat, c.i, v);
      for (let q = 0; q + 1 < xs.length; q += 2)
        for (let x = Math.ceil((xs[q] + 1) / cell - .5); (x + .5) * cell - 1 <= xs[q + 1]; x++) { pe.push((x + .5) * cell - 1); pn.push(v); }
    }
    const K = pe.length; if (K < 12) continue;
    let ce = 0, cn = 0; for (let k = 0; k < K; k++) { ce += pe[k]; cn += pn[k]; }
    ce /= K; cn /= K;
    const own = K * cell * cell, H = Math.sqrt(own / area), c0 = Math.cos(c.turn), s0 = Math.sin(c.turn);
    const overlap = q => {
      const cr = Math.cos(q.r) / q.H, sr = Math.sin(q.r) / q.H; let both = 0;
      for (let k = 0; k < K; k++) { const e = pe[k] - q.e, m = pn[k] - q.n; both += inside(e * cr - m * sr, e * sr + m * cr); }
      both *= cell * cell;
      return q.s = both / (own + area * q.H * q.H - both);
    };
    const p = climb({ e: ce - (mx * c0 + my * s0) * H, n: cn - (my * c0 - mx * s0) * H, H, r: c.turn }, overlap, .05, .012, 12);
    const o = new Float32Array(POINTS * 2); evenPoints(cat, c.i, o);
    good.push({ c, o, p, area: p.s, fit: lines(o, p, cat.wind[c.i]) + p.s * .7 });
    if (at % 400 === 0) progress(.25 + at / list.length * .35);
  }
  good.sort((a, b) => b.fit - a.fit);
  const spot = (c, p) => {
    const h = half[c.i], lat = cat.lat[c.i] / 1e5 * Math.PI / 180, lon = cat.lon[c.i] / 1e5 * Math.PI / 180;
    const e = p.e * h / 6371, m = p.n * h / 6371, z = Math.sqrt(1 - e * e - m * m);
    return { lat: Math.asin(z * Math.sin(lat) + m * Math.cos(lat)), lon: lon + Math.atan2(e, z * Math.cos(lat) - m * Math.sin(lat)), half: p.H * h, rot: p.r, sign: c.sign };
  };
  // With several pieces, many fair fits are worth keeping: the other pieces decide.
  const many = several ? good.slice(0, 1200).map(({ c, p }) => spot(c, p)) : [];
  good = good.slice(0, several ? 60 : 300).reverse(); // least promising first, so the best so far climbs

  // Final pass: nudge the best ones to line up as much of the drawn line as possible.
  const out = [];
  good.forEach(({ c, o, p, area: shared }, at) => {
    p = climb(p, q => q.s = lines(o, q, cat.wind[c.i]), .03, .006, 14);
    lines(o, p, cat.wind[c.i]);
    if (p.used < p.match - .1) return;
    place(o, p);
    out.push({
      ...spot(c, p), row: { a: cat.lat[c.i] / 1e5, o: cat.lon[c.i] / 1e5, h: half[c.i], k: island[c.i] ? 1 : 0, p: cat.points.slice(cat.start[c.i], cat.start[c.i] + cat.count[c.i] * 2) },
      match: p.match, rank: p.match + shared * .8, line: { x: Array.from(tx), y: Array.from(ty) }
    });
    out[out.length - 1].rank = contender(out[out.length - 1]); // the real score decides who goes on
    if (at % 25 === 0) progress(.6 + at / good.length * .4);
  });
  return out.sort((a, b) => b.rank - a.rank).slice(0, 90).concat(many);
}

// ---------- Looking at whole views ----------
const CELLS = 48;
// The tight wrapper around a piece, as edges [normal x, normal y, offset] that point inwards.
function rimOf(t, G) {
  const pts = [];
  for (let y = 0; y < G; y++) { let a = -1, b = -1; for (let x = 0; x < G; x++) if (t[y * G + x]) { if (a < 0) a = x; b = x; } if (a >= 0) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const half = list => { const h = []; for (const p of list) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const ring = half(pts).concat(half(pts.reverse())), edges = [];
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l) edges.push([-dy / l, dx / l, (-dy * p[0] + dx * p[1]) / l]); });
  return edges.length > 2 ? edges : null;
}
// Prepares the drawn line: evenly spread marks, and for every pixel the marks close to it.
function prepareLine(grid, G) {
  let ink = 0; for (const v of grid) ink += v;
  const dist = outlineDistance(grid, G), line = [], limit = CLOSE_ENOUGH * Math.sqrt(4 * Math.min(ink, G * G - ink) / (G * G)) * G / 2;
  for (let i = 0; i < dist.length; i++) if (!dist[i]) line.push(i);
  const M = 320, marks = new Int32Array(M), near = new Map(), reach = Math.ceil(limit);
  for (let k = 0; k < M; k++) {
    const i = marks[k] = line[Math.floor(k * line.length / M)], x = i % G, y = i / G | 0;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      if (dx * dx + dy * dy > limit * limit || x + dx < 0 || y + dy < 0 || x + dx >= G || y + dy >= G) continue;
      const j = i + dy * G + dx; if (!near.has(j)) near.set(j, []); near.get(j).push(k);
    }
  }
  const lists = new Array(G * G); for (const [j, l] of near) lists[j] = l;
  // The drawing as a coarse picture, to compare filled areas.
  const soft = new Float32Array(CELLS * CELLS); let total = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i]) { soft[Math.floor((i / G | 0) * CELLS / G) * CELLS + Math.floor(i % G * CELLS / G)] += CELLS * CELLS / (G * G); total += CELLS * CELLS / (G * G); }
  // Every coarse cell belongs to the nearest piece of the drawing. Small pieces get a fair say.
  const pieces = piecesOf(grid, G), n = Math.max(1, pieces.length), owner = new Uint8Array(CELLS * CELLS), far = new Float32Array(CELLS * CELLS).fill(1e9);
  pieces.forEach((t, p) => {
    const mine = new Set(); for (let i = 0; i < t.length; i++) if (t[i]) mine.add(Math.floor((i / G | 0) * CELLS / G) * CELLS + Math.floor(i % G * CELLS / G));
    for (const c of mine) { const x = c % CELLS, y = c / CELLS | 0; for (let j = 0; j < owner.length; j++) { const d = (j % CELLS - x) ** 2 + ((j / CELLS | 0) - y) ** 2; if (d < far[j]) { far[j] = d; owner[j] = p; } } }
  });
  const inks = new Float64Array(n), markOwner = new Uint8Array(M), markCount = new Float64Array(n);
  for (let j = 0; j < soft.length; j++) inks[owner[j]] += soft[j];
  for (let k = 0; k < M; k++) markCount[markOwner[k] = owner[Math.floor((marks[k] / G | 0) * CELLS / G) * CELLS + Math.floor(marks[k] % G * CELLS / G)]]++;
  const sum = inks.reduce((a, v) => a + Math.sqrt(v), 0) || 1, weights = Array.from(inks, v => Math.sqrt(v) / sum);
  // What makes the drawing recognisable: corners and tips, and gaps that cut into its overall outline.
  const lineWeight = new Float32Array(G * G), corner = new Float32Array(G * G), sideX = new Float32Array(G * G), sideY = new Float32Array(G * G);
  const cellWeight = new Float32Array(CELLS * CELLS).fill(1), gap = new Float32Array(CELLS * CELLS), total2 = new Float64Array((G + 1) * (G + 1));
  for (let y = 0; y < G; y++) for (let x = 0, run = 0; x < G; x++) { run += grid[y * G + x]; total2[(y + 1) * (G + 1) + x + 1] = total2[y * (G + 1) + x + 1] + run; }
  const count = (x0, y0, x1, y1) => { x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(G, x1); y1 = Math.min(G, y1); return x1 <= x0 || y1 <= y0 ? 0 : total2[y1 * (G + 1) + x1] - total2[y0 * (G + 1) + x1] - total2[y1 * (G + 1) + x0] + total2[y0 * (G + 1) + x0]; };
  const rims = pieces.map(t => rimOf(t, G)), sizes = pieces.map(t => Math.sqrt(t.reduce((a, v) => a + v, 0)));
  const depth = (p, x, y) => rims[p] ? Math.max(0, Math.min(1, Math.min(...rims[p].map(([nx, ny, d]) => nx * x + ny * y - d)) / (.22 * sizes[p]))) : 0;
  const ownerAt = i => owner[Math.floor((i / G | 0) * CELLS / G) * CELLS + Math.floor(i % G * CELLS / G)];
  for (const i of line) {
    const x = i % G + 1, y = (i / G | 0) + 1, p = ownerAt(i), q = Math.max(4, Math.round(.15 * (sizes[p] || 60))), full = (2 * q) ** 2;
    corner[i] = Math.min(1, Math.max(0, Math.abs(count(x - q, y - q, x + q, y + q) / full - .5) - .07) / .2);
    let gx = count(x, y - 5, x + 5, y + 5) - count(x - 5, y - 5, x, y + 5), gy = count(x - 5, y, x + 5, y + 5) - count(x - 5, y - 5, x + 5, y); const l = Math.hypot(gx, gy) || 1;
    sideX[i] = gx / l; sideY[i] = gy / l;
    lineWeight[i] = 1 + 3 * depth(p, x, y) + 1.5 * corner[i];
  }
  const step = G / CELLS;
  for (let j = 0; j < soft.length; j++) {
    const x = (j % CELLS + .5) * step, y = ((j / CELLS | 0) + .5) * step, p = owner[j], q = Math.max(4, Math.round(.15 * (sizes[p] || 60)));
    if (soft[j] < .5) { gap[j] = depth(p, x, y); cellWeight[j] = 1 + 2 * gap[j]; }
    else cellWeight[j] = 1 + 1.5 * Math.min(1, Math.max(0, .62 - count(Math.round(x) - q, Math.round(y) - q, Math.round(x) + q, Math.round(y) + q) / (2 * q) ** 2) / .3); // arms and tips
  }
  const markWeight = Float32Array.from(marks, i => lineWeight[i]); markCount.fill(0); inks.fill(0);
  for (let k = 0; k < M; k++) markCount[markOwner[k]] += markWeight[k];
  for (let j = 0; j < soft.length; j++) inks[owner[j]] += soft[j] * cellWeight[j];
  return { G, M, marks, dist, limit, lists, length: line.length, soft, owner, inks, markOwner, markCount, markWeight, weights, lineWeight, corner, sideX, sideY, cellWeight, gap };
}
// Sorts shapes into map squares by size and place, so the ones in a view are found quickly.
const CLASSES = [1.2, 4, 16, 64, 256, 4000];
function indexShapes(cat) {
  cat.index = CLASSES.map(() => new Map());
  for (let i = 0; i < cat.n; i++) {
    const c = CLASSES.findIndex(m => cat.half[i] <= m), size = Math.min(60, CLASSES[c] * 2 / 111.2);
    const key = Math.floor((cat.lat[i] / 1e5 + 90) / size) * 100000 + Math.floor((cat.lon[i] / 1e5 + 180) / size), m = cat.index[c];
    if (m.has(key)) m.get(key).push(i); else m.set(key, [i]);
  }
}
// Calls visit(shape number, matrix) for each shape in a view. The matrix turns outline points into view pixels.
function shapesIn(cat, [lat, lon, half, rot], G, largest, visit) {
  if (!cat.index) indexShapes(cat);
  const D = 180 / Math.PI, la = lat * D, lo = ((lon * D + 540) % 360 + 360) % 360 - 180, sl = Math.sin(lat), cl = Math.cos(lat), cr = Math.cos(rot), sr = Math.sin(rot);
  CLASSES.forEach((max, c) => {
    if (max < half * .02 || (c && CLASSES[c - 1] > half * largest)) return;
    const size = Math.min(60, max * 2 / 111.2), far = half * 1.4143 + Math.min(max, half * largest), dLat = far / 111.2, dLon = Math.min(180, dLat / Math.max(.02, Math.cos(Math.min(89, Math.abs(la) + dLat) / D)));
    const y0 = Math.floor((la - dLat + 90) / size), y1 = Math.floor((la + dLat + 90) / size), x0 = Math.floor((lo - dLon + 180) / size), x1 = Math.floor((lo + dLon + 180) / size), wrap = Math.ceil(360 / size);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const l = cat.index[c].get(y * 100000 + (x % wrap + wrap) % wrap); if (!l) continue;
      for (const i of l) {
        const h = cat.half[i]; if (h > half * largest || h < half * .02) continue;
        const a = cat.lat[i] / 1e5 / D, dl = cat.lon[i] / 1e5 / D - lon, sa = Math.sin(a), ca = Math.cos(a), cd = Math.cos(dl);
        if (sa * sl + ca * cl * cd < .5) continue;
        const e0 = 6371 * ca * Math.sin(dl), n0 = 6371 * (sa * cl - ca * sl * cd);
        const sx = (e0 * cr - n0 * sr) / half, sy = (e0 * sr + n0 * cr) / half, q = h / half;
        if (Math.abs(sx) > 1 + q * 1.42 || Math.abs(sy) > 1 + q * 1.42) continue;
        const turn = Math.atan2(Math.sin(dl), Math.cos(dl)) * sl, cg = Math.cos(turn + rot), sg = Math.sin(turn + rot), f = q * G / 2;
        visit(i, [(sx + 1) * G / 2, cg * f, -sg * f, (1 - sy) * G / 2, -sg * f, -cg * f]);
      }
    }
  });
}
// Marks the coarse cells that lie inside an outline.
const rowsX = Array.from({ length: CELLS }, () => []);
function coverCells(points, s, n, m, cover, from, scale) {
  let low = CELLS, high = -1, a = points[s + n * 2 - 2] / 127.5 - 1, b = points[s + n * 2 - 1] / 127.5 - 1, px = (m[0] + a * m[1] + b * m[2]) * scale, py = (m[3] + a * m[4] + b * m[5]) * scale;
  for (let k = 0; k < n; k++) {
    a = points[s + k * 2] / 127.5 - 1; b = points[s + k * 2 + 1] / 127.5 - 1;
    const x = (m[0] + a * m[1] + b * m[2]) * scale, y = (m[3] + a * m[4] + b * m[5]) * scale;
    const r0 = Math.max(0, Math.ceil(Math.min(y, py) - .5)), r1 = Math.min(CELLS - 1, Math.ceil(Math.max(y, py) - .5) - 1);
    for (let r = r0; r <= r1; r++) rowsX[r].push(px + (r + .5 - py) / (y - py) * (x - px));
    if (r1 >= r0) { low = Math.min(low, r0); high = Math.max(high, r1); }
    px = x; py = y;
  }
  for (let r = low; r <= high; r++) {
    const xs = rowsX[r]; if (!xs.length) continue;
    xs.sort((p, q) => p - q);
    for (let q = 0; q + 1 < xs.length; q += 2)
      for (let c = Math.max(0, Math.ceil(xs[q] - .5)), e = Math.min(CELLS - 1, Math.floor(xs[q + 1] - .5)); c <= e; c++) { const j = r * CELLS + c; cover[from + (j >> 3)] |= 1 << (j & 7); }
    xs.length = 0;
  }
}
// Which marks of the drawn line have a shoreline beside them, and how much unrelated shoreline is in view.
function judgeView(cat, view, line, bits, at, cover, from) {
  const { marks, sideX, sideY, corner } = line, plane = CELLS * CELLS / 8;
  const { G, lists } = line, { points, start, count, island } = cat, land = view[4] > 0;
  shapesIn(cat, view, G, 3, (i, m) => {
    const s = start[i], n = count[i], kind = island[i], side = cat.wind[i] * ((kind > 0) === land ? 1 : -1);
    // Three layers: the wanted kind, what cuts into it, and islands inside lakes.
    const layer = kind === 2 ? (land ? 2 : 1) : (kind === 1) === land ? 0 : land ? 1 : -1;
    if (layer >= 0) coverCells(points, s, n, m, cover, from + layer * plane, CELLS / G);
    let a = points[s + n * 2 - 2] / 127.5 - 1, b = points[s + n * 2 - 1] / 127.5 - 1, px = m[0] + a * m[1] + b * m[2], py = m[3] + a * m[4] + b * m[5];
    for (let k = 0; k < n; k++) {
      a = points[s + k * 2] / 127.5 - 1; b = points[s + k * 2 + 1] / 127.5 - 1;
      const x = m[0] + a * m[1] + b * m[2], y = m[3] + a * m[4] + b * m[5];
      if (!((x < 0 && px < 0) || (y < 0 && py < 0) || (x > G && px > G) || (y > G && py > G))) {
        const len = Math.hypot(x - px, y - py), steps = Math.max(1, Math.ceil(len / 2)), dx = (x - px) / (len || 1), dy = (y - py) / (len || 1);
        for (let q = 0; q < steps; q++) {
          const u = Math.floor(px + (x - px) * (q + .5) / steps), v = Math.floor(py + (y - py) * (q + .5) / steps);
          if (u < 0 || v < 0 || u >= G || v >= G) continue;
          const l = lists[v * G + u]; if (!l) continue;
          for (const k2 of l) {
            const c = marks[k2];
            if ((sideX[c] * dy - sideY[c] * dx) * side >= .45 - corner[c]) bits[at + (k2 >> 3)] |= 1 << (k2 & 7);
          }
        }
      }
      px = x; py = y;
    }
  });
}
// Turns covered marks and cells into a match. Each piece counts by itself, and corners, tips, gaps
// and holes count for more than plain edges.
function scoreView(line, bits, at, cover, from) {
  const { soft, owner, inks, markOwner, markCount, markWeight, weights, cellWeight } = line, n = weights.length, plane = CELLS * CELLS / 8;
  const hit = new Float64Array(n), both = new Float64Array(n), covered = new Float64Array(n);
  for (let k = 0; k < markOwner.length; k++) if (bits[at + (k >> 3)] >> (k & 7) & 1) hit[markOwner[k]] += markWeight[k];
  for (let b = 0; b < plane; b++) {
    let v = (cover[from + b] & ~cover[from + plane + b]) | cover[from + 2 * plane + b];
    for (let j = b * 8; v; j++, v >>= 1) if (v & 1) { covered[owner[j]] += cellWeight[j]; both[owner[j]] += soft[j] * cellWeight[j]; }
  }
  let match = 0, outline = 0, area = 0;
  for (let p = 0; p < n; p++) {
    const o = hit[p] / (markCount[p] || 1), a = both[p] / (covered[p] + inks[p] - both[p] || 1);
    match += weights[p] * Math.sqrt(o * a); outline += weights[p] * o; area += weights[p] * a;
  }
  return { match, outline, area };
}
