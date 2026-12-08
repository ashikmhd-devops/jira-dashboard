// DOM + 2D-canvas HUD. Everything is a pure function of (t, state): no CSS animations, so frame export is deterministic.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ease = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
const op = (el, o, y = 0, s = 1) => { el.style.opacity = o.toFixed(3); el.style.transform = `translateY(${y.toFixed(1)}px) scale(${s.toFixed(3)})`; el.style.visibility = o <= 0.001 ? 'hidden' : 'visible'; };

export function createOverlay(root, data, TL) {
  const { home, away } = data.meta;
  const draft = data.verified !== true;
  const hc = home.color, ac = away.color;
  const goalsHtml = TL.goals.map((g) => `${g.scorer} ${TL.label(g.half, g.g)}′`);
  root.innerHTML = `
  <div class="top" id="top"><span>${data.meta.brand}</span><span>${data.meta.title || 'THE MOMENTUM SHIFT'}</span></div>
  ${draft ? '<div class="draft" id="draft">DRAFT · MATCH DETAILS UNVERIFIED</div>' : ''}
  <div class="sb" id="sb">
    <div class="team" style="--c:${hc}"><div class="code">${home.short}</div><div class="bar"></div><div class="digit"><div class="col" id="d0"></div></div></div>
    <div class="team" style="--c:${ac}"><div class="code">${away.short}</div><div class="bar"></div><div class="digit"><div class="col" id="d1"></div></div></div>
    <div class="clock"><div class="min" id="min">0′</div><div class="half" id="half"></div></div>
  </div>
  <div class="banner" id="banner"><div class="bt" id="bt"></div><div class="bg" id="bg">GOAL</div><div class="bn" id="bn"></div><div class="bs" id="bs"></div></div>
  <div class="graph" id="graph"><canvas id="gc" width="1840" height="440"></canvas><div class="gl">MOMENTUM</div></div>
  <div class="foot" id="foot">Momentum: Sofascore chart, digitised · Terrain is an artistic interpretation of momentum, not measured pitch control</div>
  <div class="card intro" id="intro"><div class="i1" id="i1">${data.meta.brand}</div><div class="i2" id="i2">THE MOMENTUM<br>SHIFT</div><div class="i3" id="i3"><b style="color:${hc}">${home.name.toUpperCase()}</b> <i>v</i> <b style="color:${ac}">${away.name.toUpperCase()}</b></div><div class="i4" id="i4">${data.meta.date.toUpperCase()}${data.meta.competition ? ' · ' + data.meta.competition : ''}</div></div>
  <div class="panel" id="panel"></div>
  <div class="card end" id="end"><div class="e1" id="e1">${data.meta.brand}</div><div class="e2" id="e2">THE MOMENTUM SHIFT</div><div class="e3" id="e3">${home.name} <b>${TL.goals.filter(g=>g.team==='home').length}–${TL.goals.filter(g=>g.team==='away').length}</b> ${away.name}</div><div class="e4" id="e4">${goalsHtml.join('  ·  ')}</div><div class="e5" id="e5">FOLLOW FOR MORE TACTICAL BREAKDOWNS</div></div>`;
  const $ = (id) => root.querySelector('#' + id);
  const el = Object.fromEntries(['top', 'draft', 'sb', 'd0', 'd1', 'min', 'half', 'banner', 'bt', 'bg', 'bn', 'bs', 'graph', 'gc', 'foot', 'intro', 'i1', 'i2', 'i3', 'i4', 'panel', 'end', 'e1', 'e2', 'e3', 'e4', 'e5'].map((k) => [k, $(k)]));
  const dig = (c) => { c.innerHTML = '<span>0</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span>'; };
  dig(el.d0); dig(el.d1);

  // ---- derived stats (only what the momentum data itself supports) ----
  const share = (g0, g1) => { let p = 0, n = 0; for (let g = g0; g < g1; g += 0.25) { const v = TL.momentum(g); if (v > 0) p += v; else n -= v; } const tot = p + n || 1; return [Math.round(p / tot * 100), 100 - Math.round(p / tot * 100)]; };
  const peak = (g0, g1) => { let pm = 0, pa = 0; for (let g = g0; g < g1; g += 0.25) { const v = TL.momentum(g) * TL.scale; pm = Math.max(pm, v); pa = Math.max(pa, -v); } return [Math.round(pm), Math.round(pa)]; };
  const gs0 = (g1) => { const gs = TL.goals.filter((g) => g.g <= g1); return [gs.filter((g) => g.team === 'home').length, gs.filter((g) => g.team === 'away').length]; };
  const rows = (g1, official) => {
    const s = share(0, g1), pk = peak(0, g1), r = [];
    (official || []).forEach((o) => r.push({ l: o.label, a: o.home, b: o.away, p: o.homePct ?? (+o.home / ((+o.home + +o.away) || 1) * 100) }));
    const gH = gs0(g1)[0], gA = gs0(g1)[1];
    r.push({ l: 'MOMENTUM SHARE', a: s[0] + '%', b: s[1] + '%', p: s[0] }, { l: 'PEAK MOMENTUM', a: pk[0], b: pk[1], p: pk[0] / ((pk[0] + pk[1]) || 1) * 100 });
    const gs = TL.goals.filter((g) => g.g <= g1);
    r.push({ l: 'GOALS', a: gs.filter((g) => g.team === 'home').length, b: gs.filter((g) => g.team === 'away').length, p: gH + gA ? gH / (gH + gA) * 100 : 50 });
    return r;
  };
  const panelHtml = (title, sub, g1, official, goals) => `<div class="pt">${title}</div><div class="ps">${sub}</div>` +
    rows(g1, official).map((r) => `<div class="row"><div class="rl">${r.l}</div><div class="rv"><b style="color:${hc}">${r.a}</b><div class="rb"><i style="background:${hc};width:${r.p}%"></i><u style="background:${ac}"></u></div><b style="color:${ac}">${r.b}</b></div></div>`).join('') +
    (goals ? `<div class="gl2">${goals.map((g) => `<div style="color:${g.team === 'home' ? hc : ac}">${g.scorer} <span>${TL.label(g.half, g.g)}′</span></div>`).join('')}</div>` : '');
  const htGoals = TL.goals.filter((g) => g.g <= TL.H1);
  const htHtml = panelHtml('HALF-TIME', `${home.name} ${htGoals.filter(g=>g.team==='home').length}–${htGoals.filter(g=>g.team==='away').length} ${away.name}`, TL.H1, data.stats?.halftime, htGoals);
  const ftHtml = panelHtml('FULL-TIME', `${home.name} ${TL.goals.filter(g=>g.team==='home').length}–${TL.goals.filter(g=>g.team==='away').length} ${away.name}`, TL.G, data.stats?.fulltime, TL.goals);
  let panelMode = '';

  const gctx = el.gc.getContext('2d');
  function drawGraph(S) {
    const W = 1840, H = 440, x0 = 50, x1 = W - 50, mid = 210, amp = 175 / 0.85;
    gctx.clearRect(0, 0, W, H);
    gctx.fillStyle = 'rgba(2,4,14,.72)'; gctx.beginPath(); gctx.roundRect(0, 0, W, H, 36); gctx.fill();
    gctx.strokeStyle = 'rgba(255,255,255,.12)'; gctx.lineWidth = 2; gctx.stroke();
    const X = (g) => x0 + (g / TL.G) * (x1 - x0);
    const upto = Math.min(S.g, TL.G);
    gctx.strokeStyle = 'rgba(255,255,255,.18)'; gctx.lineWidth = 2; gctx.beginPath(); gctx.moveTo(x0, mid); gctx.lineTo(x1, mid); gctx.stroke();
    gctx.strokeStyle = 'rgba(255,255,255,.12)'; gctx.setLineDash([6, 10]); gctx.beginPath(); gctx.moveTo(X(TL.H1), 30); gctx.lineTo(X(TL.H1), 390); gctx.stroke(); gctx.setLineDash([]);
    const fill = (sign, color) => {
      const grad = gctx.createLinearGradient(0, mid - sign * 180, 0, mid); grad.addColorStop(0, color + 'ee'); grad.addColorStop(1, color + '22');
      gctx.fillStyle = grad; gctx.beginPath(); gctx.moveTo(X(0), mid);
      for (let g = 0; g <= upto; g += 0.2) { const v = TL.momentum(g) * sign; gctx.lineTo(X(g), mid - sign * Math.max(0, v) * amp); }
      gctx.lineTo(X(upto), mid); gctx.closePath(); gctx.fill();
    };
    fill(1, home.color); fill(-1, away.color);
    gctx.lineWidth = 4; gctx.lineJoin = 'round';
    gctx.strokeStyle = '#fff'; gctx.shadowColor = '#fff'; gctx.shadowBlur = 8; gctx.beginPath();
    for (let g = 0; g <= upto; g += 0.2) { const y = mid - TL.momentum(g) * amp; g === 0 ? gctx.moveTo(X(g), y) : gctx.lineTo(X(g), y); }
    gctx.globalAlpha = 0.85; gctx.stroke(); gctx.globalAlpha = 1; gctx.shadowBlur = 0;
    gctx.font = '600 36px "SF Pro Display",Inter,Arial,sans-serif'; gctx.textAlign = 'center';
    gctx.fillStyle = 'rgba(255,255,255,.5)';
    [0, 15, 30, 45, 60, 75, 90].forEach((m) => { const g = m <= 45 ? m : TL.H1 + (m - 45); gctx.fillText(m + '′', X(g), 436); });
    TL.goals.forEach((gl) => { if (S.t < gl.tImpact) return; const a = ease((S.t - gl.tImpact) / 0.4); const c = gl.team === 'home' ? home.color : away.color; const x = X(gl.g);
      gctx.globalAlpha = a; gctx.strokeStyle = gl.decisive ? '#ffd36b' : c; gctx.lineWidth = 3; gctx.beginPath(); gctx.moveTo(x, 40); gctx.lineTo(x, 380); gctx.stroke();
      gctx.fillStyle = gl.decisive ? '#ffd36b' : c; gctx.beginPath(); gctx.arc(x, 40, 12, 0, 7); gctx.fill();
      gctx.fillStyle = '#fff'; gctx.fillText(TL.label(gl.half, gl.g) + '′', x, 22); gctx.globalAlpha = 1; });
    if (S.kind === 'run' || S.kind === 'goal' || S.kind === 'ht') { const x = X(upto), y = mid - TL.momentum(upto) * amp;
      gctx.strokeStyle = 'rgba(255,255,255,.7)'; gctx.lineWidth = 2; gctx.beginPath(); gctx.moveTo(x, 30); gctx.lineTo(x, 395); gctx.stroke();
      gctx.fillStyle = '#fff'; gctx.shadowColor = '#fff'; gctx.shadowBlur = 16; gctx.beginPath(); gctx.arc(x, y, 11, 0, 7); gctx.fill(); gctx.shadowBlur = 0; }
  }

  function setDigit(col, from, to, age) { // slot-machine roll between old and new score
    const p = ease(age / 0.5), v = age > 90 || age < 0 ? to : from + (to - from) * p;
    col.style.transform = `translateY(${(-v * 1.0).toFixed(3)}em)`;
  }

  function update(t, S) {
    const total = TL.total;
    // opening card
    const introFade = 1 - ss(3.0, 3.5, t);
    op(el.intro, introFade);
    op(el.i1, ease((t - 0.3) / 0.6), (1 - ease((t - 0.3) / 0.6)) * 20);
    op(el.i2, ease((t - 0.7) / 0.8), (1 - ease((t - 0.7) / 0.8)) * 40, 0.94 + 0.06 * ease((t - 0.7) / 0.8));
    op(el.i3, ease((t - 1.5) / 0.6), (1 - ease((t - 1.5) / 0.6)) * 20);
    op(el.i4, ease((t - 1.9) / 0.6), (1 - ease((t - 1.9) / 0.6)) * 20);
    // persistent HUD
    const hud = ss(2.8, 3.6, t) * (1 - ss(total - 3.4, total - 2.9, t));
    op(el.top, ss(0.2, 1, t) * (1 - ss(2.0, 2.6, t) * 0.0)); // brand strip always on
    if (el.draft) op(el.draft, 1);
    op(el.sb, hud, (1 - hud) * -30); op(el.graph, hud, (1 - hud) * 30); op(el.foot, hud * 0.9);
    // score
    const sinceHome = S.changeAge[0], sinceAway = S.changeAge[1];
    const hs = S.score[0], as = S.score[1];
    setDigit(el.d0, Math.max(0, hs - 1), hs, sinceHome); setDigit(el.d1, Math.max(0, as - 1), as, sinceAway);
    el.d0.parentElement.style.transform = `scale(${(1 + 0.35 * Math.exp(-sinceHome * 5) * Math.sin(Math.min(sinceHome, 0.6) * 5.2)).toFixed(3)})`;
    el.d1.parentElement.style.transform = `scale(${(1 + 0.35 * Math.exp(-sinceAway * 5) * Math.sin(Math.min(sinceAway, 0.6) * 5.2)).toFixed(3)})`;
    el.d0.parentElement.style.filter = sinceHome < 1.2 ? `drop-shadow(0 0 ${(30 * Math.exp(-sinceHome * 3)).toFixed(1)}px ${home.color})` : 'none';
    el.d1.parentElement.style.filter = sinceAway < 1.2 ? `drop-shadow(0 0 ${(30 * Math.exp(-sinceAway * 3)).toFixed(1)}px ${away.color})` : 'none';
    el.min.textContent = S.kind === 'ftstats' || S.kind === 'end' ? 'FT' : S.kind === 'ht' ? 'HT' : `${S.label}′`;
    el.half.textContent = S.halfLabel;
    // goal banner
    const gl = S.goal;
    if (gl) {
      const a = S.goalAge, c = gl.team === 'home' ? home.color : away.color, gold = gl.decisive;
      const vis = ease((a - 0.4) / 0.25) * (1 - ss(gl.D - 0.55, gl.D - 0.05, a));
      el.banner.style.setProperty('--c', gold ? '#ffd36b' : c);
      el.banner.style.setProperty('--g', c);
      el.bt.textContent = `${TL.label(gl.half, gl.g)}′  ·  ${gl.tag || ''}`;
      el.bg.textContent = 'GOAL'; el.bn.textContent = gl.scorer.toUpperCase();
      el.bs.textContent = `${home.short} ${gl.after[0]} – ${gl.after[1]} ${away.short}`;
      op(el.banner, vis, (1 - vis) * 30);
      el.bg.style.transform = `scale(${(1 + 0.5 * Math.exp(-(a - 0.4) * 7)).toFixed(3)})`;
      el.bg.style.letterSpacing = `${(0.04 + 0.2 * Math.exp(-(a - 0.4) * 5)).toFixed(3)}em`;
      el.banner.classList.toggle('gold', !!gold);
    } else op(el.banner, 0);
    // stat panels
    const mode = S.kind === 'ht' ? 'ht' : S.kind === 'ftstats' ? 'ft' : '';
    if (mode !== panelMode && mode) { el.panel.innerHTML = mode === 'ht' ? htHtml : ftHtml; }
    panelMode = mode || panelMode;
    const pa = mode ? ease(S.segAge / 0.45) * (1 - ss(S.segDur - 0.3, S.segDur, S.segAge)) : 0;
    op(el.panel, pa, (1 - pa) * 40);
    if (mode) el.panel.querySelectorAll('.row').forEach((r, i) => { const rr = ease((S.segAge - 0.25 - i * 0.12) / 0.4); r.style.opacity = rr.toFixed(3); r.style.transform = `translateX(${((1 - rr) * -50).toFixed(1)}px)`; const bar = r.querySelector('i'); const w = bar.dataset.w || (bar.dataset.w = bar.style.width); bar.style.width = (parseFloat(w) * rr).toFixed(1) + '%'; });
    // end card
    const ea = S.kind === 'end' ? S.segAge : -1;
    op(el.end, S.kind === 'end' ? 1 : 0);
    [['e1', 0.15], ['e2', 0.4], ['e3', 0.9], ['e4', 1.2], ['e5', 1.7]].forEach(([k, d]) => { const r = ease((ea - d) / 0.5); op(el[k], r, (1 - r) * 24); });
    drawGraph(S);
  }
  return { update };
}
