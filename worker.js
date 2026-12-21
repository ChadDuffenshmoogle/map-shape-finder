// Searches the whole Earth for the place that looks most like the drawing.
// Runs in the background so the page stays responsive.
importScripts('shapes.js');
const R = 6371, RAD = Math.PI / 180;
const maps = {};          // name -> list of the same map at smaller and smaller sizes
let current = 0;          // number of the newest search; older ones stop

function shrinkSteps(data, w, h) {
  const list = [{ d: data, w, h }];
  while (w > 256) {
    const W = w >> 1, H = h >> 1, out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * 2 * w + x * 2;
      out[y * W + x] = (data[i] + data[i + 1] + data[i + w] + data[i + w + 1] + 2) >> 2;
    }
    data = out; w = W; h = H;
    list.push({ d: data, w, h });
  }
  return list;
}

// Picks the map size whose pixels are about as big as the gap between sample points.
function pickLevel(list, km) {
  let best = list[0];
  for (const l of list) if (40030 / l.w <= km * 1.1) best = l;
  return best;
}

// Reads the drawing (size n x n) at a point between -1 and 1; y points up.
function readDrawing(t, n, sx, sy) {
  const x = Math.min(n - 1, Math.max(0, (sx + 1) / 2 * n - .5));
  const y = Math.min(n - 1, Math.max(0, (1 - sy) / 2 * n - .5));
  const x0 = x | 0, y0 = y | 0, x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  return (t[y0 * n + x0] * (1 - fx) + t[y0 * n + x1] * fx) * (1 - fy) +
         (t[y1 * n + x0] * (1 - fx) + t[y1 * n + x1] * fx) * fy;
}

function halve(t, n) {
  const m = n / 2, o = new Float32Array(m * m);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const i = y * 2 * n + x * 2;
    o[y * m + x] = (t[i] + t[i + 1] + t[i + n] + t[i + n + 1]) / 4;
  }
  return o;
}

// Centres values on zero and scales them, so scores run from -1 to 1.
function normalise(a) {
  let m = 0, s = 0;
  for (const v of a) m += v;
  m /= a.length;
  for (let i = 0; i < a.length; i++) { a[i] -= m; s += a[i] * a[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < a.length; i++) a[i] /= s;
  return a;
}

function distance(a, b) {
  const c = Math.sin(a.lat) * Math.sin(b.lat) + Math.cos(a.lat) * Math.cos(b.lat) * Math.cos(a.lon - b.lon);
  return R * Math.acos(Math.min(1, Math.max(-1, c)));
}

// Drops results that are nearly the same place as a better one.
function distinct(list, max, gap) {
  const value = c => c.rank ?? c.score;
  list.sort((a, b) => value(b) - value(a));
  const keep = [];
  for (const c of list) {
    if (keep.every(k => distance(c, k) > gap * Math.max(c.half, k.half))) keep.push(c);
    if (keep.length >= max) break;
  }
  return keep;
}

const rest = () => new Promise(r => setTimeout(r, 0));

// Runs both searches: single islands and lakes, then whole regions of coast.
async function search(job) {
  const { id } = job, say = v => postMessage({ type: 'progress', id, value: v });
  let poses = [], areas = [], best = null;
  const finish = c => ({
    ...c, lat: c.lat / RAD, lon: ((c.lon / RAD + 540) % 360 + 360) % 360 - 180,
    rot: ((c.rot / RAD) % 360 + 360) % 360
  });
  // Tells the page whenever a new closest place turns up.
  const offer = c => {
    if (best && c.rank <= best.rank + .004) return;
    best = c; postMessage({ type: 'leader', id, result: finish(c) });
  };
  const loaded = [];
  const offerShape = ({ line: outline, ...c }) => {
    const bits = new Uint8Array(MARKS), cover = new Uint8Array(3 * PLANE);
    for (const cat of loaded) judgeView(cat, [c.lat, c.lon, c.half, c.rot, c.sign], line, bits, 0, cover, 0);
    const u = scoreView(line, bits, 0, cover, 0);
    offer({ ...c, ...u, bits, marks: line.marks, rank: u.match });
    return u.match;
  };
  const offerRegion = c => {
    let sign = c.sign || job.polarity;
    if (!sign) {
      const p = readPlace(job.map, { ...c, sign: 1 }, 256); let same = 0;
      for (let i = 0; i < p.length; i++) same += p[i] === job.grid[i];
      sign = same * 2 >= p.length ? 1 : -1;
    }
    const full = { ...c, sign }, u = lineUp(job.grid, readPlace(job.map, full, 256), 256, line);
    if (u.used >= u.match - .1) offer({ ...full, ...u, rank: u.match });
  };
  say(0);
  const steps = (job.map === 'land' ? job.parts.length : 0) + (job.regions ? 1 : 0); let done = 0;
  if (job.map === 'land') for (const part of job.parts) {
    // Each part is downloaded the first time it is needed, then kept.
    catalogues[part] ||= fetch(`shapes-${part}.json`).then(r => {
      if (!r.ok) throw new Error('part of the island and lake list did not load');
      return r.json();
    }).then(j => unpackShapes(j.data)).catch(err => { delete catalogues[part]; throw err; });
    const cat = await catalogues[part]; loaded.push(cat);
    await rest(); if (id !== current) return;
    // The biggest pieces of the drawing each get a turn as the starting point.
    const pieces = piecesOf(job.grid, 256).slice(0, 3);
    for (let p = 0; p < pieces.length; p++) {
      for (const c of searchShapes(job, pieces[p], cat, v => say((done + (p + v) / pieces.length) / steps), offerShape)) poses.push([c.lat, c.lon, c.half, c.rot, c.sign]);
      await rest(); if (id !== current) return;
    }
    done++; say(done / steps);
  }
  const minHalf = Math.max(job.map === 'land' ? 150 : 200, job.minHalf);
  if (job.regions && job.maxHalf > minHalf * 1.2) {
    const regions = await searchRegions({ ...job, minHalf }, offerRegion, v => say((done + v) / steps));
    if (!regions) return;
    for (const c of regions) {
      const u = lineUp(job.grid, readPlace(job.map, c, 256), 256, line);
      areas.push({ ...c, ...u });
    }
  }
  postMessage({ type: 'done', id, poses, regions: areas });
}

// Reads a view of the map as a grid of 0 and 1.
function readPlace(name, c, G) {
  const { d, w, h } = maps[name][0], out = new Uint8Array(G * G), v = new Uint8Array(G * G);
  const sl = Math.sin(c.lat), cl = Math.cos(c.lat), cr = Math.cos(c.rot), sr = Math.sin(c.rot), q = c.half / R;
  let sum = 0;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const sx = ((i + .5) / G * 2 - 1) * q, sy = (1 - (j + .5) / G * 2) * q;
    const e = sx * cr + sy * sr, n = sy * cr - sx * sr, z = Math.sqrt(1 - e * e - n * n);
    const la = Math.asin(Math.min(1, Math.max(-1, z * sl + n * cl))), lo = c.lon + Math.atan2(e, z * cl - n * sl);
    sum += v[j * G + i] = d[Math.min(h - 1, Math.max(0, Math.floor((.5 - la / Math.PI) * h))) * w + (Math.floor((lo / (2 * Math.PI) + 1.5) * w) & (w - 1))];
  }
  const cut = name === 'land' ? 127 : sum / v.length;
  for (let i = 0; i < v.length; i++) out[i] = (v[i] > cut) === (c.sign > 0) ? 1 : 0;
  return out;
}

async function searchRegions(job, contender, say) {
  const { id, target, polarity, rotate, minHalf, maxHalf } = job;
  const levels = maps[job.map];
  const t64 = target, t32 = halve(t64, 64), t16 = halve(t32, 32);
  const signed = c => polarity === 0 ? Math.abs(c) : c * polarity;

  let mean = 0;
  for (const v of t64) mean += v;
  mean /= t64.length;
  const minVar = Math.max(job.map === 'land' ? 300 : 60, job.map === 'land' ? .2 * mean * (1 - mean) * 65025 : 0);

  // Step 1: rough pass over every location, size and rotation.
  const N = 20, pts = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const e = ((x + .5) / N * 2 - 1) * Math.SQRT2, n = ((y + .5) / N * 2 - 1) * Math.SQRT2;
    if (e * e + n * n <= 2) pts.push([e, n]);
  }
  const K = pts.length, turns = rotate ? 24 : 1, stamps = [];
  for (let r = 0; r < turns; r++) {
    const a = r / turns * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), idx = [], val = [];
    pts.forEach(([e, n], k) => {
      const sx = e * c - n * s, sy = e * s + n * c;
      if (Math.abs(sx) <= 1 && Math.abs(sy) <= 1) { idx.push(k); val.push(readDrawing(t16, 16, sx, sy)); }
    });
    stamps.push({ a, idx: Int32Array.from(idx), val: normalise(Float32Array.from(val)) });
  }

  const sizes = [];
  for (let h = minHalf; h <= maxHalf * 1.001; h *= 1.25) sizes.push(h);
  const work = sizes.map(h => 1 / (h * h)), total = work.reduce((a, b) => a + b, 0);
  const patch = new Float32Array(K), row = new Int32Array(K), col = new Float64Array(K);
  let found = [], done = 0;

  for (let si = 0; si < sizes.length; si++) {
    const half = sizes[si], L = pickLevel(levels, half * .1414), { d, w, h } = L, mask = w - 1;
    const step = .2 * half / R;
    let list = [], floor = -1, lastRest = performance.now();
    for (let lat = -58 * RAD; lat <= 74 * RAD; lat += step) {
      const sl = Math.sin(lat), cl = Math.cos(lat);
      for (let k = 0; k < K; k++) {
        const e = pts[k][0] * half / R, n = pts[k][1] * half / R, z = Math.sqrt(1 - e * e - n * n);
        const la = Math.asin(Math.min(1, Math.max(-1, z * sl + n * cl)));
        const lo = Math.atan2(e, z * cl - n * sl);
        row[k] = Math.min(h - 1, Math.max(0, Math.floor((.5 - la / Math.PI) * h))) * w;
        col[k] = lo / (2 * Math.PI) * w + w;
      }
      const lonStep = step / cl / (2 * Math.PI) * w;
      for (let cx = 0; cx < w; cx += lonStep) {
        let sp = 0, spp = 0;
        for (let k = 0; k < K; k++) {
          const v = d[row[k] + ((cx + col[k]) & mask)];
          patch[k] = v; sp += v; spp += v * v;
        }
        if (spp / K - (sp / K) * (sp / K) < minVar) continue;
        let best = -2, turn = 0;
        for (let r = 0; r < turns; r++) {
          const { idx, val } = stamps[r], m = idx.length;
          let a = 0, b = 0, c = 0;
          for (let j = 0; j < m; j++) { const v = patch[idx[j]]; a += v; b += v * v; c += v * val[j]; }
          const vr = b - a * a / m;
          if (vr < minVar * m) continue;
          const s = signed(c / Math.sqrt(vr));
          if (s > best) { best = s; turn = stamps[r].a; }
        }
        if (best > floor) {
          list.push({ lat, lon: (cx / w * 2 - 1) * Math.PI, half, rot: turn, score: best });
          if (list.length > 3000) {
            list.sort((p, q) => q.score - p.score); list.length = 1000; floor = list[999].score;
          }
        }
      }
      if (performance.now() - lastRest > 120) {
        const part = (lat / RAD + 58) / 132 * work[si];
        say((done + part) / total * .7);
        await rest(); lastRest = performance.now();
        if (id !== current) return;
      }
    }
    done += work[si];
    const top = distinct(list, 60, .5);
    top.slice(0, 3).forEach(contender);
    found = found.concat(top);
  }

  // Step 2: nudge the best places until they stop improving.
  const grids = {};
  for (const [n, src, sn] of [[24, t32, 32], [64, t64, 64]]) {
    const v = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
      v[y * n + x] = readDrawing(src, sn, (x + .5) / n * 2 - 1, 1 - (y + .5) / n * 2);
    grids[n] = normalise(v);
  }
  function rate(c, n) {
    const t = grids[n], { d, w, h } = pickLevel(levels, 2 * c.half / n);
    const sl = Math.sin(c.lat), cl = Math.cos(c.lat), cr = Math.cos(c.rot), sr = Math.sin(c.rot), q = c.half / R;
    let a = 0, b = 0, s = 0;
    for (let j = 0; j < n; j++) {
      const sy = (1 - (j + .5) / n * 2) * q;
      for (let i = 0; i < n; i++) {
        const sx = ((i + .5) / n * 2 - 1) * q;
        const e = sx * cr + sy * sr, no = sy * cr - sx * sr, z = Math.sqrt(1 - e * e - no * no);
        const la = Math.asin(Math.min(1, Math.max(-1, z * sl + no * cl)));
        const lo = c.lon + Math.atan2(e, z * cl - no * sl);
        const x = (lo / (2 * Math.PI) + 1.5) * w - .5;
        const y = Math.min(h - 1.001, Math.max(0, (.5 - la / Math.PI) * h - .5));
        const xf = Math.floor(x), x0 = xf & (w - 1), x1 = (x0 + 1) & (w - 1), y0 = y | 0, fx = x - xf, fy = y - y0;
        const p = y0 * w, v = (d[p + x0] * (1 - fx) + d[p + x1] * fx) * (1 - fy) + (d[p + w + x0] * (1 - fx) + d[p + w + x1] * fx) * fy;
        a += v; b += v * v; s += v * t[j * n + i];
      }
    }
    const vr = b - a * a / (n * n);
    if (vr < minVar * n * n * .8) return { score: -1, sign: 1 };
    const raw = s / Math.sqrt(vr);
    return { score: signed(raw), sign: polarity || (raw < 0 ? -1 : 1) };
  }
  function improve(c, n, move) {
    c = { ...c, ...rate(c, n) };
    for (let loop = 0; loop < 60 && move > .006; loop++) {
      const m = move * c.half / R, k = 1 + move * .8, options = [
        { lat: c.lat + m }, { lat: c.lat - m },
        { lon: c.lon + m / Math.cos(c.lat) }, { lon: c.lon - m / Math.cos(c.lat) },
        { half: c.half * k }, { half: c.half / k }];
      if (rotate) options.push({ rot: c.rot + move }, { rot: c.rot - move });
      let best = c;
      for (const o of options) {
        const p = { ...c, ...o };
        if (p.half < minHalf || p.half > maxHalf || p.lat < -60 * RAD || p.lat > 76 * RAD) continue;
        Object.assign(p, rate(p, n));
        if (p.score > best.score) best = p;
      }
      if (best === c) move /= 2; else c = best;
    }
    return c;
  }
  async function pass(list, n, move, from, to) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      out.push(improve(list[i], n, move));
      if (n === 64) contender(out[i]);
      if (i % 4 === 3) {
        say(from + (to - from) * i / list.length);
        await rest();
        if (id !== current) return null;
      }
    }
    return out;
  }
  let list = await pass(distinct(found, 140, .5), 24, .12, .7, .85);
  if (!list) return;
  list = await pass(distinct(list, 24, .7), 64, .04, .85, 1);
  if (!list) return;
  return distinct(list, 12, .7).filter(c => c.score > 0);
}

const MARKS = 40, PLANE = CELLS * CELLS / 8;
let line = null, lineFor = null;
onmessage = e => {
  const m = e.data, fail = err => postMessage({ type: 'error', id: m.id, key: m.key, message: String(err && err.message || err) });
  if (m.type === 'map') maps[m.name] = shrinkSteps(m.data, m.w, m.h);
  if (m.type === 'search') { current = m.id; line = prepareLine(m.grid, 256); lineFor = m.id; search(m).catch(fail); }
  if (m.type === 'stop') current = -1;
  if (m.type === 'judge' || m.type === 'scene') (async () => {
    const mine = []; for (const c of Object.values(catalogues)) mine.push(await c);
    if (m.type === 'judge') {
      const n = m.views.length / 5, bytes = MARKS, cells = 3 * PLANE, bits = new Uint8Array(n * bytes), cover = new Uint8Array(n * cells);
      if (lineFor === m.id) for (let i = 0; i < n; i++) for (const c of mine) judgeView(c, m.views.subarray(i * 5, i * 5 + 5), line, bits, i * bytes, cover, i * cells);
      postMessage({ key: m.key, bits, cover, line: line && { marks: line.marks, soft: line.soft, owner: line.owner, inks: line.inks, markOwner: line.markOwner, markCount: line.markCount, markWeight: line.markWeight, weights: line.weights, cellWeight: line.cellWeight } });
    } else {
      const shapes = [];
      for (const c of mine) shapesIn(c, m.view, 2, 3, (i, t) => {
        const p = new Float32Array(c.count[i] * 2);
        for (let k = 0; k < c.count[i]; k++) {
          const a = c.points[c.start[i] + k * 2] / 127.5 - 1, b = c.points[c.start[i] + k * 2 + 1] / 127.5 - 1;
          p[k * 2] = (t[0] + a * t[1] + b * t[2]) / 2; p[k * 2 + 1] = (t[3] + a * t[4] + b * t[5]) / 2;
        }
        shapes.push({ k: c.island[i] ? 1 : 0, h: c.half[i], p });
      });
      postMessage({ key: m.key, shapes });
    }
  })().catch(fail);
};
