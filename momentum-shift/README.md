# The Momentum Shift

Cinematic 3D match-momentum visualisation for Total Football Tactics. Three.js + GLSL, procedural Web Audio,
Vite preview, Playwright + FFmpeg export (1080×1920, 60 fps, H.264 + AAC, deterministic).

## Run

```bash
cd momentum-shift
npm install
npx playwright install chromium     # Mac: first time only
npm run dev                         # preview at http://localhost:5173
```

Preview controls: play/pause, restart, scrubber, mute, one button per goal. Add `?q=full` for full-res preview
(default is half-res for smooth playback). Sound needs one click (browser autoplay rule).

## Export the MP4

```bash
npm run export -- --out out/final.mp4 --workers 3     # ≈ 12 min on a 4-core Linux box (software GL)
```

Options: `--match <name>` · `--fps 60` · `--scale 1` · `--crf 14` · `--workers N` · `--publish` · `--from/--to <frame>` (partial render)
· `npm run export:audio` renders only the WAV soundtrack. Exported video has no controls.
Every frame is a pure function of time `t` (`window.__renderFrame(t)`); audio is rendered offline by the same
scheduler the preview uses, so video and sound stay locked. On macOS Chromium uses Metal; set `CHROME_PATH` to use another browser.

## Render a future match (no code changes)

1. Copy `public/matches/barca-mci-2026-12-08.json` → `public/matches/<new-name>.json`.
2. Edit `meta` (names, short codes, colours, date, competition), `goals`, and `momentum.graphPoints`.
3. `npm run export -- --match <new-name> --out out/<new-name>.mp4`

`graphPoints` = `[{ "minute": 12.4, "half": 1, "value": -17.9 }, …]`. Positive = home, negative = away, `scale` = value that maps to full height
(100). Points are interpolated with a monotone cubic, so every peak and trough is preserved; nothing is smoothed or invented.
`half` is optional: if absent it is inferred from the minute resetting, or from minute > 45.
`stats.halftime` / `stats.fulltime` (optional) take `[{ "label": "SHOTS", "home": 7, "away": 4 }]`; with none, the panels show only
figures derived from the momentum data (share, peak) and goals. Goal `tag` is the headline ("THE WINNER"); the winner is detected
automatically (last goal that put the winner ahead for good) and gets the extra shockwaves + gold, or set `"decisive": true`.
To convert another V3-style prototype: `node scripts/import-v3.mjs <prototype.html> public/matches/<name>.json`.

## Draft tag

While `"verified": false` the video carries "DRAFT · MATCH DETAILS UNVERIFIED". Check the result, scorers, minutes and competition against an
official source, set `"verified": true` (or pass `--publish`) and re-render.

## Layout

`src/timeline.js` (45 s timeline, momentum interpolation, goal freezes) · `src/scene.js` (terrain GLSL, particles, bloom, camera) ·
`src/overlay.js` (scoreboard, graph, cards) · `src/audio.js` (procedural sound) · `src/main.js` (glue + preview) ·
`scripts/export.mjs` · `reference/` (V3 prototype + terrain reference screenshot).
