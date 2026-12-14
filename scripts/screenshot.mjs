#!/usr/bin/env node
// Usage: node scripts/screenshot.mjs "/projects=projects" "/__gallery?demo=02=demo02" [--base http://localhost:5173]
// Each argument is `route=name`; the LAST '=' separates the name. Saves apps/web/screenshots-out/<name>.png at 1394x868.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'apps/web/screenshots-out');
const args = process.argv.slice(2);
let base = process.env.BASE_URL ?? 'http://localhost:5173';
const pairs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') { base = args[++i]; continue; }
  const idx = args[i].lastIndexOf('=');
  if (idx < 1) { console.error(`Bad argument "${args[i]}", expected route=name`); process.exit(2); }
  pairs.push([args[i].slice(0, idx), args[i].slice(idx + 1)]);
}
if (pairs.length === 0) { console.error('Usage: node scripts/screenshot.mjs route=name [route=name ...]'); process.exit(2); }

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1394, height: 868 }, deviceScaleFactor: 1 });
for (const [route, name] of pairs) {
  await page.goto(base + route, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const file = join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(`${route} -> ${file}`);
}
await browser.close();
