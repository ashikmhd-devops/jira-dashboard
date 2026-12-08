// usage: node scripts/shot.mjs out_dir t1 t2 ...   (PNG screenshots of exact frames)
import fs from 'node:fs';
import { open } from './browser.mjs';
const [dir, ...ts] = process.argv.slice(2); fs.mkdirSync(dir, { recursive: true });
const { page, close } = await open({ query: 'export=1' });
for (const t of ts) { const t0 = Date.now(); await page.evaluate((t) => window.__renderFrame(t), +t); await page.screenshot({ path: `${dir}/t${t}.png` }); console.log(t, Date.now() - t0, 'ms'); }
await close();
