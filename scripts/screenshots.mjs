// Renders verification screenshots with headless Chromium (SwiftShader WebGL2).
// Usage: node scripts/screenshots.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
// Resolve playwright from the project or a global install.
const { chromium } = createRequire(import.meta.url)('playwright');
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5173/';
const out = process.argv[3] ?? 'screenshots';
mkdirSync(out, { recursive: true });

const common = 'auto=0&time=8&scale=1&quality=2';
const shots = [
  ['default', `yaw=-0.55&pitch=0.105&dist=15&${common}`],
  ['lensing-off', `yaw=-0.55&pitch=0.105&dist=15&lensing=0&${common}`],
  ['edge-on', `yaw=0&pitch=0&dist=15&${common}`],
  ['above', `yaw=0.4&pitch=0.9&dist=18&${common}`],
  ['mass-2', `yaw=-0.55&pitch=0.105&dist=18&mass=2&${common}`],
  ['close-up', `yaw=4.8&pitch=0.26&dist=9.3&mass=1.5&${common}`],
  ['no-doppler', `yaw=-0.55&pitch=0.105&dist=15&doppler=0&${common}`],
];
const only = process.env.ONLY?.split(',');

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text()); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
for (const [name, q] of shots) {
  if (only && !only.includes(name)) continue;
  const t0 = Date.now();
  await page.goto(`${base}?${q}`);
  // Wait for a few frames to be rendered (SwiftShader is slow).
  await page.waitForFunction(() => document.querySelector('canvas.view.ready'), null, { timeout: 180000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(`${name}: ${Date.now() - t0} ms`);
}
await browser.close();
