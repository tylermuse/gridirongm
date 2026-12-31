// Shared by capture.mjs and rec3d.mjs: a headless Chrome on the College app.
// Needs playwright-core (set PLAYWRIGHT_CORE to its folder if it is not installed here) and Chrome (CHROME_PATH).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core';
export const { chromium } = await import(pw);
export const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
/** The College app to capture from: a local `next dev` of apps/bs-college-football by default. */
export const BASE = process.env.BASE || 'http://localhost:3000';
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** A persistent profile under .work/, so the throwaway league made by `capture.mjs league` survives between steps. */
export async function open({ w = 1280, h = 900, dpr = 3 } = {}) {
  const ctx = await chromium.launchPersistentContext(path.join(HERE, '.work', 'profile'), {
    executablePath: CHROME, headless: true, viewport: { width: w, height: h }, deviceScaleFactor: dpr,
    args: ['--no-first-run', '--force-color-profile=srgb'],
  });
  const page = ctx.pages()[0] || await ctx.newPage();
  page.on('pageerror', e => console.log('pageerror:', String(e).slice(0, 200)));
  return { ctx, page };
}
