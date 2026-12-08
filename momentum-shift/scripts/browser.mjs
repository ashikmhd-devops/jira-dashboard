import { chromium } from 'playwright';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function open({ query = '', width = 1080, height = 1920 } = {}) {
  const server = await createServer({ root, server: { port: 5199, strictPort: false }, logLevel: 'error' });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const mac = process.platform === 'darwin';
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: mac ? ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=metal']
              : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox']
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log('[page]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`${url}?${query}`);
  await page.waitForFunction('window.__ready === true', null, { timeout: 120000 });
  return { page, close: async () => { await browser.close(); await server.close(); } };
}
