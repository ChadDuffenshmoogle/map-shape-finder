// Shares one search between several helpers (worker.js) and puts their answers together.
// Every helper holds only some of the islands and lakes. To judge a whole view, each one reports
// which parts of the drawn line its own shapes cover, and the answers are combined.
function createTeam(workers, PARTS = 6) {
  const R = 6371, RAD = Math.PI / 180;
  let job = 0, ask = 0, state = null;
  const waiting = new Map();

  function call(message) {
    const key = ++ask;
    return new Promise((ok, no) => {
      waiting.set(key, { ok, no, left: workers.length, got: [] });
      workers.forEach(w => w.postMessage({ ...message, key }));
    });
  }
  function heard(i, m) {
    if (m.key) {
      const w = waiting.get(m.key); if (!w) return;
      if (m.type === 'error') { waiting.delete(m.key); w.no(new Error(m.message)); return; }
      w.got[i] = m; if (!--w.left) { waiting.delete(m.key); w.ok(w.got); }
      return;
    }
    if (!state || m.id !== job) return;
    if (m.type === 'progress') { state.progress[i] = m.value; state.show(state.progress.reduce((a, b) => a + b, 0) / workers.length * .8); }
    if (m.type === 'leader') state.leader(m.result);
    if (m.type === 'done') { state.poses.push(...m.poses); state.regions.push(...m.regions); state.finish(); }
    if (m.type === 'error') { state.failed++; state.finish(); }
  }

  // Scores a list of views. A view is [lat, lon, half width in km, angle, 1 for land or -1 for water].
  async function judge(id, views) {
    const flat = new Float64Array(views.length * 5); views.forEach((v, i) => flat.set(v, i * 5));
    const answers = await call({ type: 'judge', id, views: flat }), { bytes, cells, about } = answers[0];
    if (!about) return [];
    state.marks = about.marks;
    const { soft, owner, inks, markOwner, markCount, weights } = about, n = weights.length;
    return views.map((view, i) => {
      const bits = new Uint8Array(bytes), hit = new Float64Array(n), both = new Float64Array(n), covered = new Float64Array(n);
      for (let b = 0; b < bytes; b++) {
        for (const a of answers) bits[b] |= a.bits[i * bytes + b];
        for (let k = 0; k < 8; k++) if (bits[b] >> k & 1) hit[markOwner[b * 8 + k]]++;
      }
      for (let b = 0; b < cells; b++) {
        let v = 0; for (const a of answers) v |= a.cover[i * cells + b];
        for (let j = b * 8; v; j++, v >>= 1) if (v & 1) { covered[owner[j]]++; both[owner[j]] += soft[j]; }
      }
      // Each piece: the share of its line with a shore beside it, combined with the share of area in common.
      let match = 0, outline = 0, area = 0;
      for (let p = 0; p < n; p++) {
        const o = hit[p] / (markCount[p] || 1), r = both[p] / (covered[p] + inks[p] - both[p] || 1);
        match += weights[p] * Math.sqrt(o * r); outline += weights[p] * o; area += weights[p] * r;
      }
      return { view, bits, outline, area, match };
    });
  }
  function nudges([la, lo, h, r, s], m, rotate) {
    const d = m * h / R, all = [[la + d, lo, h, r, s], [la - d, lo, h, r, s], [la, lo + d / Math.cos(la), h, r, s], [la, lo - d / Math.cos(la), h, r, s], [la, lo, h * (1 + m), r, s], [la, lo, h / (1 + m), r, s]];
    if (rotate) all.push([la, lo, h, r + m, s], [la, lo, h, r - m, s]);
    return all;
  }
  const gap = (a, b) => R * Math.acos(Math.min(1, Math.sin(a[0]) * Math.sin(b[0]) + Math.cos(a[0]) * Math.cos(b[0]) * Math.cos(a[1] - b[1])));
  function distinct(list, max) {
    const keep = [];
    for (const c of list) {
      if (keep.every(k => gap(c.view, k.view) > .7 * Math.max(c.view[2], k.view[2]))) keep.push(c);
      if (keep.length >= max) break;
    }
    return keep;
  }
  // Turns the covered marks into a picture of which parts of the drawn line line up.
  function covered(bits) {
    const G = 256, ok = new Uint8Array(G * G), { grid, marks } = state;
    for (let i = 0; i < grid.length; i++) {
      const x = i % G, y = i / G | 0;
      if (!((x < G - 1 && grid[i] !== grid[i + 1]) || (y < G - 1 && grid[i] !== grid[i + G]))) continue;
      let low = 1e9, pick = 0;
      for (let k = 0; k < marks.length; k++) { const d = (marks[k] % G - x) ** 2 + ((marks[k] / G | 0) - y) ** 2; if (d < low) { low = d; pick = k; } }
      ok[i] = bits[pick >> 3] >> (pick & 7) & 1;
    }
    return ok;
  }
  const result = c => ({
    lat: c.view[0] / RAD, lon: ((c.view[1] / RAD + 540) % 360 + 360) % 360 - 180, half: c.view[2], rot: ((c.view[3] / RAD) % 360 + 360) % 360,
    sign: c.view[4], match: c.match, outline: c.outline, area: c.area, ok: c.ok || covered(c.bits)
  });

  // on: { progress(share), leader(result) }. Resolves to { results, failed } or null when a newer search took over.
  async function search(details, on) {
    const id = ++job; let best = 0;
    workers.forEach(w => w.postMessage({ type: 'stop' }));
    const lead = r => { if (r.match > best) { best = r.match; on.leader(r); } };
    const found = await new Promise(ok => {
      let left = workers.length;
      state = { grid: details.grid, progress: workers.map(() => 0), poses: [], regions: [], failed: 0, show: on.progress, leader: lead, finish() { if (!--left) ok(this); } };
      const shares = workers.map(() => []);
      if (details.map === 'land') for (let p = 0; p < PARTS; p++) shares[(p + 1) % workers.length].push(p);
      workers.forEach((w, i) => w.postMessage({ ...details, type: 'search', id, parts: shares[i], regions: i === 0 }));
    });
    if (id !== job) return null;
    let list = [];
    if (found.poses.length) {
      list = (await judge(id, found.poses)).sort((a, b) => b.match - a.match);
      if (id !== job) return null;
      list = distinct(list, details.several ? 150 : 50);
      let move = details.several ? .06 : .02;
      const rounds = details.several ? 14 : 5;
      for (let r = 0; r < rounds; r++) {
        const tries = [], from = [];
        list.forEach((c, i) => { for (const v of nudges(c.view, move, details.rotate)) if (v[2] >= details.minHalf && v[2] <= details.maxHalf) { tries.push(v); from.push(i); } });
        const scored = await judge(id, tries); if (id !== job) return null;
        let better = 0;
        scored.forEach((c, k) => { if (c.match > list[from[k]].match) { list[from[k]] = c; better++; } });
        list.sort((a, b) => b.match - a.match);
        if (better < list.length * .3) move /= 2;
        if (details.several && r % 4 === 3) list = list.slice(0, Math.max(40, list.length >> 1));
        lead(result(list[0])); on.progress(.8 + .2 * (r + 1) / rounds);
      }
    }
    list.push(...found.regions.map(c => ({ ...c, view: [c.lat, c.lon, c.half, c.rot, c.sign] })));
    return { results: distinct(list.sort((a, b) => b.match - a.match), 12).filter(c => c.match > 0).map(result), failed: found.failed };
  }
  // The exact outlines of every island and lake inside a view.
  async function scene(m) {
    const answers = await call({ type: 'scene', view: [m.lat * RAD, m.lon * RAD, m.half, m.rot * RAD, m.sign] });
    return answers.flatMap(a => a.shapes).sort((a, b) => b.h - a.h); // big ones first, so small ones stay visible
  }
  return { search, scene, heard };
}
