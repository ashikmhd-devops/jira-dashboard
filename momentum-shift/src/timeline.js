// Pure timeline: maps real seconds -> match state. No rendering here.
export const TOTAL = 45;
const FIXED = { intro: 3.5, ht: 3.2, ftStats: 3.5, end: 3.5 };
const FREEZE = { normal: 2.5, decisive: 3.7 };

function edge(h0, h1, d0, d1) {
  let m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (Math.sign(m) !== Math.sign(d0)) m = 0;
  else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(m) > 3 * Math.abs(d0)) m = 3 * d0;
  return m;
}
// Monotone cubic (PCHIP): passes through every sample, never overshoots => peaks/troughs preserved.
function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  if (n === 2) m[0] = m[1] = d[0];
  else {
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
    }
    m[0] = edge(h[0], h[1], d[0], d[1]); m[n - 1] = edge(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  }
  return (x) => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    const t = (x - xs[lo]) / h[lo], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo] + (t3 - 2 * t2 + t) * h[lo] * m[lo] + (-2 * t3 + 3 * t2) * ys[lo + 1] + (t3 - t2) * h[lo] * m[lo + 1];
  };
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function buildTimeline(data) {
  // ---- normalise momentum points into halves ----
  let pts = data.momentum.graphPoints.map((p) => ({ ...p }));
  if (pts.some((p) => p.half == null)) {
    let split = -1; for (let i = 1; i < pts.length; i++) if (pts[i].minute < pts[i - 1].minute) split = i;
    pts.forEach((p, i) => { p.half = split >= 0 ? (i < split ? 1 : 2) : (p.minute <= 45 ? 1 : 2); });
  }
  const h1 = pts.filter((p) => p.half === 1), h2 = pts.filter((p) => p.half === 2);
  const H1 = Math.max(45, ...h1.map((p) => p.minute)), H2 = Math.max(90, ...h2.map((p) => p.minute));
  const G = H1 + (H2 - 45);
  const toG = (half, minute) => (half === 1 ? minute : H1 + (minute - 45));
  const scale = data.momentum.scale || Math.max(100, ...pts.map((p) => Math.abs(p.value)));
  const series = pts.map((p) => ({ g: toG(p.half, p.minute), v: clamp(p.value / scale, -1, 1), half: p.half, minute: p.minute }));
  const f = pchip(series.map((s) => s.g), series.map((s) => s.v));
  const momentum = (g) => f(clamp(g, 0, G));

  // ---- goals ----
  const goals = data.goals.map((gl) => ({ ...gl, half: gl.half || (gl.minute <= 45 ? 1 : 2) })).map((gl) => ({ ...gl, g: toG(gl.half, gl.minute) })).sort((a, b) => a.g - b.g);
  let sc = [0, 0];
  goals.forEach((gl, i) => { gl.i = i; sc[gl.team === 'home' ? 0 : 1]++; gl.after = [...sc]; });
  const win = sc[0] > sc[1] ? 'home' : sc[1] > sc[0] ? 'away' : null;
  let lastFlip = -1; // last goal after which the winner leads and keeps leading
  goals.forEach((gl, i) => { const lead = win === 'home' ? gl.after[0] - gl.after[1] : gl.after[1] - gl.after[0]; if (win && lead >= 1 && (i === 0 ? 0 : (win === 'home' ? goals[i - 1].after[0] - goals[i - 1].after[1] : goals[i - 1].after[1] - goals[i - 1].after[0])) <= 0) lastFlip = i; });
  goals.forEach((gl, i) => { gl.decisive = gl.decisive ?? i === lastFlip; gl.D = gl.decisive ? FREEZE.decisive : FREEZE.normal; });

  // ---- segments ----
  const freezeSum = goals.reduce((a, g) => a + g.D, 0);
  const runTime = TOTAL - FIXED.intro - FIXED.ht - FIXED.ftStats - FIXED.end - freezeSum;
  const rate = G / runTime; // match minutes per second
  const segs = []; let t = 0;
  const push = (kind, dur, extra = {}) => { segs.push({ kind, t0: t, t1: t + dur, ...extra }); t += dur; };
  push('intro', FIXED.intro);
  const run = (g0, g1, half) => {
    let cur = g0;
    for (const gl of goals.filter((x) => x.half === half)) {
      push('run', (gl.g - cur) / rate, { g0: cur, g1: gl.g, half }); cur = gl.g;
      push('goal', gl.D, { g0: gl.g, g1: gl.g, half, goal: gl }); gl.t0 = segs.at(-1).t0; gl.tImpact = gl.t0 + 0.35;
    }
    push('run', (g1 - cur) / rate, { g0: cur, g1, half });
  };
  run(0, H1, 1); push('ht', FIXED.ht, { g0: H1, g1: H1, half: 1 }); run(H1, G, 2);
  push('ftstats', FIXED.ftStats, { g0: G, g1: G, half: 2 }); push('end', FIXED.end, { g0: G, g1: G, half: 2 });
  segs.at(-1).t1 = TOTAL;
  const marks = {
    kickoff: segs.find((s) => s.kind === 'run' && s.half === 1).t0,
    halftime: segs.find((s) => s.kind === 'ht').t0,
    kickoff2: segs.find((s) => s.kind === 'run' && s.half === 2).t0,
    fulltime: segs.find((s) => s.kind === 'ftstats').t0
  };
  const label = (half, g) => {
    const m = half === 1 ? g : 45 + (g - H1);
    const lim = half === 1 ? 45 : 90;
    return m >= lim ? (m < lim + 1 && m - lim < 1e-6 ? `${lim}` : `${lim}+${Math.max(1, Math.floor(m - lim + 1e-6))}`) : `${Math.floor(m + 1e-6)}`;
  };
  return { segs, goals, G, H1, H2, rate, series, momentum, marks, scale, label, win, total: TOTAL, toG };
}

export function stateAt(TL, t) {
  t = clamp(t, 0, TL.total - 1e-6);
  const seg = TL.segs.find((s) => t >= s.t0 && t < s.t1) || TL.segs.at(-1);
  const u = (t - seg.t0) / (seg.t1 - seg.t0);
  const g = seg.kind === 'run' ? seg.g0 + (seg.g1 - seg.g0) * u : (seg.g0 ?? 0);
  const half = seg.half || 1;
  const score = [0, 0], changeAge = [99, 99];
  for (const gl of TL.goals) if (t >= gl.tImpact) { const k = gl.team === 'home' ? 0 : 1; score[k]++; changeAge[k] = t - gl.tImpact; }
  const gs = seg.kind === 'goal' ? seg.goal : null;
  const halfLabel = seg.kind === 'intro' ? '' : seg.kind === 'ht' ? 'HALF TIME' : seg.kind === 'ftstats' || seg.kind === 'end' ? 'FULL TIME' : half === 1 ? '1ST HALF' : '2ND HALF';
  // total pause seconds elapsed (terrain flow stops on the dramatic beat)
  let pauses = 0; for (const gl of TL.goals) pauses += clamp(t - gl.t0, 0, 0.35);
  return { t, seg, kind: seg.kind, segAge: t - seg.t0, segDur: seg.t1 - seg.t0, g, half, score, changeAge, goal: gs, goalAge: gs ? t - seg.t0 : -1, label: TL.label(half, g), halfLabel, m: TL.momentum(g), flow: t - pauses };
}
