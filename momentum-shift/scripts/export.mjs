// Deterministic frame-by-frame export: 1080x1920, 60fps, H.264 + AAC.
// usage: node scripts/export.mjs [--match name] [--out out/file.mp4] [--fps 60] [--workers 2] [--scale 1] [--crf 14] [--publish] [--from 0 --to 2700]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { open } from './browser.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); if (i < 0) return d; const v = process.argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const match = arg('match', 'barca-mci-2026-12-08'), fps = +arg('fps', 60), workers = +arg('workers', 1), scale = +arg('scale', 1), crf = +arg('crf', 14), publish = !!arg('publish', false);
const out = path.resolve(arg('out', `out/${match}.mp4`)); fs.mkdirSync(path.dirname(out), { recursive: true });
const tmp = fs.mkdtempSync(path.join(path.dirname(out), '.tmp-'));
const W = Math.round(1080 * scale), H = Math.round(1920 * scale);
const query = `export=1&match=${match}&scale=${scale}${publish ? '&publish=1' : ''}`;
const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] }); if (r.status) throw new Error(`${cmd} failed`); };

// 1) audio, rendered offline in the page from the same scheduler the preview uses
let total;
{
  const { page, close } = await open({ query, width: W, height: H });
  total = await page.evaluate(() => window.__TL.total);
  const { b64, peak } = await page.evaluate(() => window.__renderAudio());
  fs.writeFileSync(`${tmp}/audio.wav`, Buffer.from(b64, 'base64'));
  console.log(`audio rendered, pre-limit peak ${peak.toFixed(2)}`);
  await close();
}
if (arg('audio-only', false)) { fs.copyFileSync(`${tmp}/audio.wav`, out.replace(/\.mp4$/, '.wav')); fs.rmSync(tmp, { recursive: true, force: true }); console.log('wrote', out.replace(/\.mp4$/, '.wav')); process.exit(0); }
const N = Math.round(total * fps), from = +arg('from', 0), to = Math.min(N, +arg('to', N));

// 2) frames -> chunks (parallel workers, each its own browser)
const per = Math.ceil((to - from) / workers);
const t0 = Date.now(); let done = 0;
await Promise.all(Array.from({ length: workers }, async (_, w) => {
  const a = from + w * per, b = Math.min(to, a + per); if (a >= b) return;
  const { page, close } = await open({ query, width: W, height: H });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', String(fps), '-g', String(fps), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', `${tmp}/c${w}.mkv`], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = a; i < b; i++) {
    await page.evaluate((t) => window.__renderFrame(t), i / fps);
    const png = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
    if (++done % 60 === 0) { const el = (Date.now() - t0) / 1000; console.log(`${done}/${to - from} frames  ${(done / el).toFixed(2)} fps  ETA ${Math.round((to - from - done) / (done / el) / 60)} min`); }
  }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r)); await close();
}));

// 3) concat chunks + mux AAC audio
fs.writeFileSync(`${tmp}/list.txt`, Array.from({ length: workers }, (_, w) => `file 'c${w}.mkv'`).filter((l) => fs.existsSync(`${tmp}/${l.slice(6, -1)}`)).join('\n'));
const dur = ((to - from) / fps).toFixed(3);
run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${tmp}/list.txt`, '-ss', (from / fps).toFixed(3), '-i', `${tmp}/audio.wav`,
  '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-t', dur, '-movflags', '+faststart', out]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('wrote', out);
