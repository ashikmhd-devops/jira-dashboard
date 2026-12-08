// Fully procedural, seeded audio. scheduleAudio() is used for BOTH live preview (AudioContext)
// and the export (OfflineAudioContext) so the MP4 sound equals the preview, sample for sample.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function noiseBuf(ctx, sec, seed, color) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0), r = rng(seed);
  let l = 0, b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (color === 'brown') { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; }
    else if (color === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
    else d[i] = w;
  }
  // seamless loop: crossfade tail into head
  const f = Math.floor(ctx.sampleRate * 0.25);
  for (let i = 0; i < f; i++) { const a = i / f; d[i] = d[i] * a + d[n - f + i] * (1 - a); }
  return b;
}
function impulse(ctx, sec, seed) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c), r = rng(seed + c * 17); for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
  return b;
}

export function crowdLevel(TL, t, S) { // 0..1 intensity driven by momentum + match phase
  const m = Math.abs(S.m);
  let I = 0.22 + 0.55 * Math.pow(clamp(m / 0.8, 0, 1), 0.8);
  const k = S.kind;
  if (k === 'intro') I *= 0.0 + clamp((t - 3.0) / 0.5, 0, 1) * 0;
  if (k === 'ht') I = 0.18;
  if (k === 'ftstats') I = 0.28 * (1 - clamp(S.segAge / 3.0, 0, 1) * 0.6);
  if (k === 'end') I = 0.1 * (1 - clamp(S.segAge / 2.0, 0, 1));
  return I;
}

export function scheduleAudio(ctx, dest, TL, stateAt, { from = 0, base = null } = {}) {
  const t0 = base ?? ctx.currentTime + 0.06;
  const when = (t) => t0 + (t - from);
  const R = rng(1234);
  const master = ctx.createGain(); master.gain.value = 0.9;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
  const makeup = ctx.createGain(); makeup.gain.value = 1.75;
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
  master.connect(comp); comp.connect(makeup); makeup.connect(lim); lim.connect(dest);
  const rev = ctx.createConvolver(); rev.buffer = impulse(ctx, 2.4, 99);
  const revG = ctx.createGain(); revG.gain.value = 0.35; rev.connect(revG); revG.connect(master);
  const send = (node, amt) => { const g = ctx.createGain(); g.gain.value = amt; node.connect(g); g.connect(rev); };
  const brown = noiseBuf(ctx, 6, 5, 'brown'), pink = noiseBuf(ctx, 6, 6, 'pink'), white = noiseBuf(ctx, 3, 7, 'white');
  const sources = [];
  const loop = (buf, off = 0) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(t0, off); sources.push(s); return s; };
  const env = (g, t, a, peak, dec, floor = 0.0001) => { const T = when(t); if (T + a + dec < t0) return; g.gain.setValueAtTime(floor, Math.max(T, t0)); g.gain.exponentialRampToValueAtTime(peak, Math.max(T, t0) + a); g.gain.exponentialRampToValueAtTime(floor, Math.max(T, t0) + a + dec); };
  const upcoming = (t, dur = 0) => when(t) + dur >= t0;

  // ---- crowd bed, follows momentum ----
  const murmur = ctx.createGain(), roar = ctx.createGain(), air = ctx.createGain();
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.5;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200;
  loop(brown).connect(lp); lp.connect(murmur); murmur.connect(master);
  loop(pink, 1.7).connect(bp); bp.connect(roar); roar.connect(master); send(roar, 0.25);
  loop(white, 0.4).connect(hp); hp.connect(air); air.connect(master);
  const step = 1 / 20;
  murmur.gain.setValueAtTime(0, t0); roar.gain.setValueAtTime(0, t0); air.gain.setValueAtTime(0, t0);
  for (let t = from; t <= TL.total + 1e-6; t += step) {
    const S = stateAt(TL, t); let I = crowdLevel(TL, t, S);
    let duck = 1; for (const gl of TL.goals) { const a = t - gl.t0; if (a >= 0 && a < 0.35) duck = Math.min(duck, 1 - 0.8 * Math.sin(Math.min(1, a / 0.2) * Math.PI / 2)); else if (a >= 0.35 && a < 0.9) duck = Math.min(duck, 0.2 + 0.8 * clamp((a - 0.35) / 0.55, 0, 1)); }
    if (t > TL.total - 0.8) duck *= clamp((TL.total - t) / 0.8, 0, 1);
    if (S.kind === 'intro') { I = 0; }
    const intro = S.kind === 'run' && S.t < TL.marks.kickoff + 1.5 ? clamp((S.t - TL.marks.kickoff) / 1.5, 0.15, 1) : 1;
    const T = when(t);
    murmur.gain.linearRampToValueAtTime((0.10 + 0.30 * I) * duck * intro, T);
    roar.gain.linearRampToValueAtTime(0.28 * Math.pow(I, 1.7) * duck * intro, T);
    air.gain.linearRampToValueAtTime(0.012 * I * duck * intro, T);
    bp.frequency.linearRampToValueAtTime(900 + 900 * I, T);
  }

  // ---- whistle ----
  const whistle = (t, dur) => {
    if (!upcoming(t, dur)) return; const T = Math.max(when(t), t0);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(0.2, T + 0.025); g.gain.setValueAtTime(0.2, T + dur - 0.06); g.gain.exponentialRampToValueAtTime(0.0001, T + dur);
    const trill = ctx.createGain(); trill.gain.value = 0.55; const lfo = ctx.createOscillator(); lfo.frequency.value = 36; const lg = ctx.createGain(); lg.gain.value = 0.45; lfo.connect(lg); lg.connect(trill.gain);
    trill.connect(g); g.connect(master); send(g, 0.3);
    [2860, 2894].forEach((f, i) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f * 0.985, T); o.frequency.linearRampToValueAtTime(f * 1.012, T + 0.12); const og = ctx.createGain(); og.gain.value = i ? 0.5 : 1; o.connect(og); og.connect(trill); o.start(T); o.stop(T + dur + 0.05); });
    lfo.start(T); lfo.stop(T + dur + 0.05);
    const n = ctx.createBufferSource(); n.buffer = white; n.loop = true; const nb = ctx.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 3100; nb.Q.value = 5; const ng = ctx.createGain(); ng.gain.value = 0.25; n.connect(nb); nb.connect(ng); ng.connect(g); n.start(T); n.stop(T + dur + 0.05);
  };
  const m = TL.marks;
  whistle(m.kickoff, 0.75);
  whistle(m.halftime, 0.4); whistle(m.halftime + 0.62, 0.4);
  whistle(m.kickoff2, 0.75);
  whistle(m.fulltime, 0.35); whistle(m.fulltime + 0.55, 0.35); whistle(m.fulltime + 1.1, 0.9);

  // ---- helpers for hits ----
  const boom = (t, vol, f0 = 120, f1 = 36, dec = 1.5) => {
    if (!upcoming(t, dec)) return; const T = Math.max(when(t), t0);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f0, T); o.frequency.exponentialRampToValueAtTime(f1, T + 0.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(vol, T + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, T + dec);
    o.connect(g); g.connect(master); send(g, 0.5); o.start(T); o.stop(T + dec + 0.1);
    const n = ctx.createBufferSource(); n.buffer = white; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, T); f.frequency.exponentialRampToValueAtTime(80, T + 0.3);
    const ng = ctx.createGain(); ng.gain.setValueAtTime(vol * 0.9, T); ng.gain.exponentialRampToValueAtTime(0.0001, T + 0.35); n.connect(f); f.connect(ng); ng.connect(master); n.start(T); n.stop(T + 0.4);
  };
  const riser = (t, dur, vol) => {
    if (!upcoming(t, dur)) return; const T = Math.max(when(t), t0);
    const n = ctx.createBufferSource(); n.buffer = pink; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(300, T); f.frequency.exponentialRampToValueAtTime(5000, T + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(vol, T + dur * 0.95); g.gain.linearRampToValueAtTime(0, T + dur);
    n.connect(f); f.connect(g); g.connect(master); send(g, 0.3); n.start(T); n.stop(T + dur + 0.05);
  };
  const burstNoise = (t, att, dec, vol, fa, fb, q = 0.8, buf = pink) => {
    if (!upcoming(t, att + dec)) return; const T = Math.max(when(t), t0);
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(fa, T); f.frequency.exponentialRampToValueAtTime(fb, T + att + dec);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(vol, T + att); g.gain.exponentialRampToValueAtTime(0.0001, T + att + dec);
    n.connect(f); f.connect(g); g.connect(master); send(g, 0.35); n.start(T, R() * 2); n.stop(T + att + dec + 0.05);
  };
  const tone = (t, dur, f, vol, type = 'triangle') => {
    if (!upcoming(t, dur)) return; const T = Math.max(when(t), t0);
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, T); g.gain.exponentialRampToValueAtTime(vol, T + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, T + dur);
    o.connect(g); g.connect(master); send(g, 0.6); o.start(T); o.stop(T + dur + 0.05);
  };

  // ---- opening: low swell + riser into kick-off ----
  riser(0.2, 3.2, 0.12);
  tone(0.2, 3.3, 55, 0.12, 'sawtooth'); tone(0.2, 3.3, 82.4, 0.06, 'sawtooth');
  boom(0.35, 0.5, 90, 40, 1.8);

  // ---- goals ----
  for (const gl of TL.goals) {
    const T = gl.t0, I = gl.tImpact, home = gl.team === 'home', big = gl.decisive;
    riser(T + 0.02, 0.33, 0.16);
    boom(I, big ? 1.0 : 0.85, 130, 34, big ? 2.2 : 1.6);
    if (home) {
      burstNoise(I, 0.14, big ? 3.4 : 2.4, big ? 0.55 : 0.42, 700, 1700, 0.7);          // full-throated roar
      burstNoise(I + 0.05, 0.2, big ? 3.0 : 2.0, 0.3, 1900, 2600, 1.0);                  // sparkle of cheering
      burstNoise(I + 0.1, 0.35, 1.8, 0.22, 420, 780, 3.0, brown);                        // vowel-like "ooh/aah" chant body
      for (let i = 0; i < (big ? 9 : 5); i++) burstNoise(I + 0.15 + i * 0.17, 0.02, 0.12, 0.1, 2300 + R() * 600, 2800, 1.4, white); // claps
    } else {
      burstNoise(I, 0.2, 1.5, 0.2, 1500, 500, 0.7);                                      // muted away-end cheer
      burstNoise(I + 0.05, 0.1, 1.6, 0.34, 900, 260, 0.6);                               // home groan: falling pitch
      burstNoise(I + 0.2, 0.5, 1.2, 0.14, 600, 280, 2.2, brown);
      tone(I + 0.05, 1.2, 98, 0.05, 'sine');
    }
    if (big) { // extra impact + gold shimmer
      boom(I + 0.5, 0.65, 110, 40, 1.8);
      [1318.5, 1568, 1975.5, 2637].forEach((f, i) => tone(I + 0.3 + i * 0.09, 1.6, f, 0.05, 'sine'));
      riser(I + 0.45, 0.4, 0.1);
    }
  }
  // ---- end sting ----
  const E = TL.segs.find((s) => s.kind === 'end').t0;
  boom(E + 0.1, 0.55, 100, 40, 2.4);
  [110, 164.8, 220, 329.6].forEach((f, i) => tone(E + 0.1 + i * 0.04, 3.2, f, 0.045, 'sine'));

  return { stop() { sources.forEach((s) => { try { s.stop(); } catch (e) { /* already stopped */ } }); try { master.disconnect(); } catch (e) { /* noop */ } }, master };
}

// Render the whole soundtrack offline -> 16-bit stereo WAV bytes (Uint8Array)
export async function renderWav(TL, stateAt, sr = 44100) {
  const ctx = new OfflineAudioContext(2, Math.ceil(sr * TL.total), sr);
  scheduleAudio(ctx, ctx.destination, TL, stateAt, { from: 0, base: 0 });
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0), Rr = buf.getChannelData(1), n = L.length, out = new DataView(new ArrayBuffer(44 + n * 4));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * 4, true); out.setUint16(32, 4, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, n * 4, true);
  let peak = 0; for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(Rr[i]));
  const g = peak > 0.97 ? 0.97 / peak : 1;
  for (let i = 0; i < n; i++) { out.setInt16(44 + i * 4, clamp(L[i] * g, -1, 1) * 32767, true); out.setInt16(46 + i * 4, clamp(Rr[i] * g, -1, 1) * 32767, true); }
  return { bytes: new Uint8Array(out.buffer), peak };
}
