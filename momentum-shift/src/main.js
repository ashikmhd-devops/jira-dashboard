import { buildTimeline, stateAt } from './timeline.js';
import { createScene } from './scene.js';
import { createOverlay } from './overlay.js';
import { scheduleAudio, renderWav } from './audio.js';

const q = new URLSearchParams(location.search);
const EXPORT = q.has('export');
document.body.classList.toggle('export', EXPORT);
const W = 1080, H = 1920;
const matchName = q.get('match') || 'barca-mci-2026-12-08';
const data = await (await fetch(`/matches/${matchName}.json`)).json();
if (q.has('publish')) data.verified = true;
const TL = buildTimeline(data);
const canvas = document.getElementById('gl');
const scale = EXPORT ? (+q.get('scale') || 1) : (q.get('q') === 'full' ? 1 : 0.5);
const sc = createScene(canvas, Math.round(W * scale), Math.round(H * scale), data, TL);
const ui = createOverlay(document.getElementById('ui'), data, TL);

function renderFrame(t) { const S = stateAt(TL, t); sc.render(t, S); ui.update(t, S); }
window.__TL = TL; window.__renderFrame = renderFrame;
window.__renderAudio = async () => { const { bytes, peak } = await renderWav(TL, stateAt); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return { b64: btoa(s), peak }; };

// ---------- preview controls ----------
const stage = document.getElementById('stage');
function fit() { if (EXPORT) return; const s = Math.min((innerHeight - 56) / H, innerWidth / W); stage.style.transform = `scale(${s})`; stage.parentElement.style.height = `${H * s}px`; stage.parentElement.style.width = `${W * s}px`; stage.parentElement.style.margin = '0 auto'; stage.parentElement.style.display = 'block'; }
if (!EXPORT) {
  addEventListener('resize', fit); fit();
  const $ = (id) => document.getElementById(id);
  let t = 0, playing = false, last = 0, stopAt = null, muted = false, actx = null, out = null, voice = null;
  const seek = $('seek'), label = $('time'), play = $('play');
  seek.max = Math.round(TL.total * 1000);
  const startAudio = () => {
    stopAudio(); if (!actx) { actx = new AudioContext(); out = actx.createGain(); out.connect(actx.destination); }
    out.gain.value = muted ? 0 : 1; actx.resume();
    voice = scheduleAudio(actx, out, TL, stateAt, { from: t });
  };
  const stopAudio = () => { if (voice) { voice.stop(); voice = null; } };
  const draw = () => { renderFrame(t); seek.value = Math.round(t * 1000); label.textContent = `${t.toFixed(1)} / ${TL.total.toFixed(1)}`; };
  const setPlaying = (p) => { playing = p; play.textContent = p ? 'Pause' : 'Play'; if (p) { if (t >= TL.total - 0.05) t = 0; startAudio(); last = 0; } else stopAudio(); };
  play.onclick = () => { stopAt = null; setPlaying(!playing); };
  $('restart').onclick = () => { t = 0; stopAt = null; draw(); setPlaying(true); };
  seek.oninput = () => { t = +seek.value / 1000; stopAt = null; draw(); if (playing) startAudio(); };
  $('mute').onclick = () => { muted = !muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; if (out) out.gain.value = muted ? 0 : 1; };
  TL.goals.forEach((g) => { const b = document.createElement('button'); b.textContent = `⚽ ${TL.label(g.half, g.g)}′ ${g.scorer.split(' ').pop()}`; b.onclick = () => { t = Math.max(0, g.t0 - 0.6); stopAt = g.t0 + g.D + 1.0; draw(); setPlaying(true); }; $('goals').appendChild(b); });
  const loop = (now) => { if (playing) { const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now; t += dt; if (stopAt && t >= stopAt) { t = stopAt; setPlaying(false); } if (t >= TL.total) { t = TL.total - 1e-3; setPlaying(false); } draw(); } requestAnimationFrame(loop); };
  draw(); requestAnimationFrame(loop);
}
window.__ready = true;
