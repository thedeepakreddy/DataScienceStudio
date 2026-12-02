// DESIGN PREVIEW ONLY (dev tool). Delete src/modelPreview/ and model-preview.html before merging to main.
// Real models trained here in the browser on a churn-like sample (six columns), so every chart in
// the preview is a real computation: cross-validation, learning curves, a tree, a probability
// map, a confusion matrix and permutation importance. In the studio, the engine sends the same.
import type { BoundaryFrame, FeatureWeight, LossHistory, Outcome, TreeNode } from '../components/model/theatre/types';

let seed = 11;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- the sample
export const COLS = [
  { name: 'Tenure', unit: 'months', min: 0, max: 72, fmt: (v: number) => `${Math.round(v)} mo` },
  { name: 'Monthly charges', unit: '$', min: 18, max: 118, fmt: (v: number) => `$${Math.round(v)}` },
  { name: 'Contract', unit: '', min: 0, max: 2, fmt: (v: number) => ['monthly', 'one year', 'two years'][Math.round(v)] },
  { name: 'Tech support', unit: '', min: 0, max: 1, fmt: (v: number) => (v >= 0.5 ? 'yes' : 'no') },
  { name: 'Paperless billing', unit: '', min: 0, max: 1, fmt: (v: number) => (v >= 0.5 ? 'yes' : 'no') },
  { name: 'Age', unit: 'years', min: 18, max: 80, fmt: (v: number) => `${Math.round(v)}` },
];
const F = COLS.length;
type Row = { x: number[]; raw: number[]; y: 0 | 1 };
const rows: Row[] = Array.from({ length: 1100 }, () => {
  const contract = rnd() < 0.55 ? 0 : rnd() < 0.55 ? 1 : 2;
  const tenure = clamp(18 + contract * 16 + gauss() * 18, 0, 72);
  const charges = clamp(68 + gauss() * 26, 18, 118);
  const support = rnd() < 0.35 ? 1 : 0, paperless = rnd() < 0.6 ? 1 : 0, age = clamp(44 + gauss() * 15, 18, 80);
  const z = 0.9 - 0.055 * tenure + 0.028 * charges - 1.1 * contract - 0.8 * support + 0.35 * paperless + 0.004 * (age - 44) - 1.6 + gauss() * 0.8;
  const flip = rnd() < 0.08;
  const raw = [tenure, charges, contract, support, paperless, age];
  return { raw, x: raw.map((v, i) => (v - COLS[i].min) / (COLS[i].max - COLS[i].min)), y: ((z > 0) !== flip ? 1 : 0) as 0 | 1 };
});
const cvRows = rows.slice(0, 800), heldOut = rows.slice(800);
export const ROWS = { total: rows.length, train: cvRows.length, heldOut: heldOut.length, leaveShare: rows.filter(r => r.y).length / rows.length };

// ---------------------------------------------------------------- models
type Predict = (x: number[]) => number;
type Model = (train: Row[]) => Predict;
const sig = (z: number) => 1 / (1 + Math.exp(-z));
type Stump = { f: number; t: number; l: number; r: number };
const THRESH = Array.from({ length: 24 }, (_, i) => (i + 1) / 25);

function fitStump(tr: Row[], g: number[]): Stump {
  let best: Stump = { f: 0, t: 0.5, l: 0, r: 0 }, bestGain = -Infinity;
  for (let f = 0; f < F; f++) for (const t of THRESH) {
    let sl = 0, nl = 0, sr = 0, nr = 0;
    for (let i = 0; i < tr.length; i++) { if (tr[i].x[f] < t) { sl += g[i]; nl++; } else { sr += g[i]; nr++; } }
    if (!nl || !nr) continue;
    const gain = (sl * sl) / nl + (sr * sr) / nr;   // reduction in squared error
    if (gain > bestGain) { bestGain = gain; best = { f, t, l: (sl / nl) * 4, r: (sr / nr) * 4 }; }
  }
  return best;
}
/** Gradient boosting with depth-1 trees on log loss; records the real error of every round. */
function boost(tr: Row[], rounds: number, lr: number, watch?: Row[]) {
  const Ft = tr.map(() => 0), Fw = (watch ?? []).map(() => 0), stumps: Stump[] = [];
  const loss: LossHistory = { train: [], valid: [] };
  const ll = (d: Row[], f: number[]) => -d.reduce((a, r, i) => { const p = clamp(sig(f[i]), 1e-9, 1 - 1e-9); return a + (r.y ? Math.log(p) : Math.log(1 - p)); }, 0) / d.length;
  for (let k = 0; k < rounds; k++) {
    const s = fitStump(tr, tr.map((r, i) => r.y - sig(Ft[i])));
    stumps.push(s);
    tr.forEach((r, i) => { Ft[i] += lr * (r.x[s.f] < s.t ? s.l : s.r); });
    watch?.forEach((r, i) => { Fw[i] += lr * (r.x[s.f] < s.t ? s.l : s.r); });
    if (watch) { loss.train.push(ll(tr, Ft)); loss.valid.push(ll(watch, Fw)); }
  }
  const predict = (x: number[], upto = stumps.length) => sig(stumps.slice(0, upto).reduce((a, s) => a + lr * (x[s.f] < s.t ? s.l : s.r), 0));
  return { predict, loss };
}

type Node = { f?: number; t?: number; left?: Node; right?: Node; n: number; pos: number };
function cart(d: Row[], depth: number, minLeaf = 12): Node {
  const pos = d.filter(r => r.y).length;
  if (depth === 0 || d.length < 2 * minLeaf || pos === 0 || pos === d.length) return { n: d.length, pos };
  const gini = (n: number, p: number) => (n ? (2 * p * (n - p)) / n : 0);
  let best: { f: number; t: number; g: number } | null = null;
  for (let f = 0; f < F; f++) for (const t of THRESH) {
    let nl = 0, pl = 0; for (const r of d) if (r.x[f] < t) { nl++; pl += r.y; }
    const nr = d.length - nl, pr = pos - pl;
    if (nl < minLeaf || nr < minLeaf) continue;
    const g = gini(nl, pl) + gini(nr, pr); if (!best || g < best.g) best = { f, t, g };
  }
  if (!best) return { n: d.length, pos };
  const b = best;
  return { f: b.f, t: b.t, n: d.length, pos, left: cart(d.filter(r => r.x[b.f] < b.t), depth - 1, minLeaf), right: cart(d.filter(r => r.x[b.f] >= b.t), depth - 1, minLeaf) };
}
const leafP = (n: Node, x: number[]): number => (n.f === undefined ? n.pos / n.n : x[n.f] < n.t! ? leafP(n.left!, x) : leafP(n.right!, x));

const MODELS: [string, Model][] = [
  ['Gradient boosting', tr => boost(tr, 60, 0.3).predict],
  ['Random forest', tr => {
    const trees = Array.from({ length: 25 }, () => cart(Array.from({ length: tr.length }, () => tr[Math.floor(rnd() * tr.length)]), 5, 6));
    return x => trees.reduce((a, t) => a + leafP(t, x), 0) / trees.length;
  }],
  ['Decision tree', tr => { const t = cart(tr, 4); return x => leafP(t, x); }],
  ['Logistic regression', tr => {
    const w = new Array(F + 1).fill(0);
    for (let e = 0; e < 400; e++) {
      const g = new Array(F + 1).fill(0);
      for (const r of tr) { const p = sig(w[0] + r.x.reduce((a, v, i) => a + w[i + 1] * v, 0)); g[0] += p - r.y; r.x.forEach((v, i) => { g[i + 1] += (p - r.y) * v; }); }
      for (let i = 0; i <= F; i++) w[i] -= (3 * g[i]) / tr.length;
    }
    return x => sig(w[0] + x.reduce((a, v, i) => a + w[i + 1] * v, 0));
  }],
  ['k-nearest neighbours', tr => x => {
    const d = tr.map(o => ({ y: o.y, d: o.x.reduce((a, v, i) => a + (v - x[i]) ** 2, 0) })).sort((a, b) => a.d - b.d).slice(0, 15);
    return d.reduce((a, o) => a + o.y, 0) / d.length;
  }],
];

// ---------------------------------------------------------------- 1 · the race: real 5-fold cross-validation
const K = 5;
const foldOf = (k: number) => ({ test: cvRows.filter((_, i) => i % K === k), train: cvRows.filter((_, i) => i % K !== k) });
const accuracy = (p: Predict, d: Row[]) => d.filter(r => (p(r.x) >= 0.5) === (r.y === 1)).length / d.length;
const fitted: Record<string, Predict[]> = {};
export const CV = MODELS.map(([name, m]) => {
  fitted[name] = [];
  return {
    name,
    folds: Array.from({ length: K }, (_, k) => { const { train, test } = foldOf(k); const p = m(train); fitted[name].push(p); return accuracy(p, test); }),
  };
});
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
export const WINNER = [...CV].sort((a, b) => mean(b.folds) - mean(a.folds))[0];
const winnerPredict = MODELS.find(m => m[0] === WINNER.name)![1](cvRows);

// ---------------------------------------------------------------- 2 · learning curve: real error per round
const lc = boost(cvRows.slice(0, 320), 220, 0.5, heldOut);
export const LOSS: LossHistory = lc.loss;

// ---------------------------------------------------------------- 3 · what matters: permutation importance per fold
export const IMPORTANCE: (FeatureWeight & { lo: number; hi: number })[] = COLS.map((c, f) => {
  const drops = fitted[WINNER.name].map((p, k) => {
    const { test } = foldOf(k);
    const base = accuracy(p, test);
    const shuffled = test.map(r => r.x[f]).sort(() => rnd() - 0.5);
    const perm = test.map((r, i) => ({ ...r, x: r.x.map((v, j) => (j === f ? shuffled[i] : v)) }));
    return base - accuracy(p, perm);
  });
  return { name: c.name, importance: mean(drops), lo: Math.min(...drops), hi: Math.max(...drops) };
}).sort((a, b) => b.importance - a.importance);

// ---------------------------------------------------------------- 4 · the map: the winner's probability on the top two numeric columns
const numeric = [0, 1, 5];
const top2 = IMPORTANCE.map(i => COLS.findIndex(c => c.name === i.name)).filter(f => numeric.includes(f)).slice(0, 2);
const median = (f: number) => { const v = cvRows.map(r => r.x[f]).sort((a, b) => a - b); return v[v.length >> 1]; };
const typical = COLS.map((_, f) => median(f));
export const MAP_AXES = {
  x: COLS[top2[0]], y: COLS[top2[1]],
  held: COLS.filter((_, f) => !top2.includes(f)).map((c, i) => `${c.name} ${c.fmt(c.min + typical[COLS.indexOf(c)] * (c.max - c.min))}`.trim()).filter((_, i) => i < 4),
};
export function mapFrame(): BoundaryFrame {
  const R = 60, C = 90;
  const grid = Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => {
    const x = [...typical]; x[top2[0]] = c / (C - 1); x[top2[1]] = 1 - r / (R - 1); return winnerPredict(x);
  }));
  const points = heldOut.slice(0, 240).map(r => ({ x: r.x[top2[0]], y: r.x[top2[1]], label: r.y }));
  return { points, grid, checkpoint: '' };
}

// ---------------------------------------------------------------- 5 · the tree, with real row counts
const toTree = (n: Node): TreeNode => (n.f === undefined
  ? { leaf: { label: n.pos / n.n >= 0.5 ? 'leaves' : 'stays', share: n.pos / n.n }, n: n.n, pos: n.pos }
  : { feature: COLS[n.f].name, threshold: COLS[n.f].fmt(COLS[n.f].min + n.t! * (COLS[n.f].max - COLS[n.f].min)), n: n.n, pos: n.pos, left: toTree(n.left!), right: toTree(n.right!),
      // Categories read as words: the left branch is every value below the cut.
      rule: [2, 3, 4].includes(n.f) ? `${COLS[n.f].name} is ${COLS[n.f].fmt(COLS[n.f].min + Math.floor(n.t! * (COLS[n.f].max - COLS[n.f].min) - 1e-9) )}` : undefined });
export const TREE = toTree(cart(cvRows, 3, 20));

// ---------------------------------------------------------------- 6 · the result on held-out rows
export const OUTCOME: Outcome = heldOut.reduce((o, r) => {
  const p = winnerPredict(r.x) >= 0.5;
  if (p && r.y) o.truePos++; else if (!p && !r.y) o.trueNeg++; else if (p) o.falsePos++; else o.falseNeg++;
  return o;
}, { truePos: 0, trueNeg: 0, falsePos: 0, falseNeg: 0 });
