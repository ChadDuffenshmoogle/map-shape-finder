// Turns an uploaded picture into one clean silhouette.
// px: colour values of a 512 x 512 canvas. box: where the picture sits on it (left, top, right, bottom).
const SIZE = 512;

// How different every pixel is from the background, which is taken from the picture's edge.
function difference(px, box) {
  const [l, t, r, b] = box, edge = [[], [], []];
  const take = (x, y) => { const i = (y * SIZE + x) * 4; for (let c = 0; c < 3; c++) edge[c].push(px[i + c]); };
  for (let x = l; x < r; x++) for (const d of [1, 4]) { take(x, Math.min(b - 1, t + d)); take(x, Math.max(t, b - 1 - d)); }
  for (let y = t; y < b; y++) for (const d of [1, 4]) { take(Math.min(r - 1, l + d), y); take(Math.max(l, r - 1 - d), y); }
  const back = edge.map(v => v.sort((a, b) => a - b)[v.length >> 1]), out = new Float32Array(SIZE * SIZE);
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const i = (y * SIZE + x) * 4;
    out[y * SIZE + x] = Math.max(Math.abs(px[i] - back[0]), Math.abs(px[i + 1] - back[1]), Math.abs(px[i + 2] - back[2]));
  }
  return out;
}
// Softens by averaging neighbours, first along rows and then along columns.
function soften(a, r) {
  for (let pass = 0; pass < 2; pass++) for (const [step, line] of [[1, SIZE], [SIZE, 1]]) {
    const o = new Float32Array(a.length);
    for (let k = 0; k < SIZE; k++) {
      let sum = 0;
      for (let i = -r; i < SIZE; i++) {
        if (i + r < SIZE) sum += a[k * line + (i + r) * step];
        if (i - r - 1 >= 0) sum -= a[k * line + (i - r - 1) * step];
        if (i >= 0) o[k * line + i * step] = sum / (2 * r + 1);
      }
    }
    a = o;
  }
  return a;
}
// The cutoff that best separates two groups of values.
function bestCutoff(a) {
  const h = new Array(256).fill(0); let sum = 0, n = 0, s = 0, best = -1, cut = 128;
  for (const v of a) { h[v | 0]++; sum += v | 0; }
  for (let i = 0; i < 255; i++) {
    n += h[i]; s += i * h[i];
    if (!n || n === a.length) continue;
    const v = n * (a.length - n) * (s / n - (sum - s) / (a.length - n)) ** 2;
    if (v > best) { best = v; cut = i + 1; }
  }
  return cut;
}
// Groups of touching pixels with the given value.
function groups(m, value) {
  const seen = new Uint8Array(m.length), all = [];
  for (let s = 0; s < m.length; s++) if (m[s] === value && !seen[s]) {
    const q = [s]; seen[s] = 1; let edge = false;
    for (let h = 0; h < q.length; h++) {
      const i = q[h], x = i % SIZE, y = i / SIZE | 0;
      if (!x || !y || x === SIZE - 1 || y === SIZE - 1) edge = true;
      for (const j of [x ? i - 1 : i, x < SIZE - 1 ? i + 1 : i, y ? i - SIZE : i, y < SIZE - 1 ? i + SIZE : i])
        if (m[j] === value && !seen[j]) { seen[j] = 1; q.push(j); }
    }
    q.edge = edge; all.push(q);
  }
  return all;
}
// detail 1 (simplest) to 10 (keeps the most). cut 0 means choose it automatically.
function silhouette(px, box, detail, cut) {
  const r = Math.max(1, Math.round((11 - detail) * .8)), soft = soften(difference(px, box), r);
  const limit = cut || Math.max(12, bestCutoff(soft));
  let m = new Uint8Array(soft.length);
  for (let i = 0; i < m.length; i++) m[i] = soft[i] >= limit ? 1 : 0;
  // Bridge narrow gaps: grow, then shrink back.
  const grown = soften(Float32Array.from(m), r); for (let i = 0; i < m.length; i++) m[i] = grown[i] > .12 ? 1 : 0;
  const shrunk = soften(Float32Array.from(m), r); for (let i = 0; i < m.length; i++) m[i] = shrunk[i] > .88 ? 1 : 0;
  // Drop specks, then fill small holes.
  let inks = groups(m, 1), most = Math.max(0, ...inks.map(g => g.length));
  for (const g of inks) if (g.length < most * .04) for (const i of g) m[i] = 0;
  for (const g of groups(m, 0)) if (!g.edge && g.length < most * .08) for (const i of g) m[i] = 1;
  return { mask: m, cut: limit };
}
