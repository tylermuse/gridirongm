// Render motion.html frame by frame (deterministic) -> MP4.
//   node render.mjs wide|square [--stills 1.2,4,...]
// Needs playwright-core (set PLAYWRIGHT_CORE to its folder if it is not installed here), Chrome and ffmpeg.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const pw = process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core';
const { chromium } = await import(pw);
const FPS = 30, SCALE = 1.5;
const mode = process.argv[2] === 'square' ? 'square' : 'wide';
const [W, H] = mode === 'wide' ? [1280, 720] : [720, 720];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--force-color-profile=srgb'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
await page.goto(`${pathToFileURL(path.join(here, 'motion.html')).href}?mode=${mode}`);
await page.waitForLoadState('networkidle');
await page.evaluate(() => document.fonts.ready);
await page.evaluate(() => window.READY);
const stage = page.locator('#stage');
const at = process.argv.indexOf('--stills');
if (at > 0) {
  fs.mkdirSync(path.join(here, 'stills'), { recursive: true });
  for (const ts of process.argv[at + 1].split(',')) {
    await page.evaluate(t => window.render(t), Number(ts));
    await stage.screenshot({ path: path.join(here, 'stills', `${mode}_${ts}.jpg`), type: 'jpeg', quality: 88 });
  }
  await browser.close();
} else {
  const n = Math.round(await page.evaluate(() => window.DURATION) * FPS);
  const tmp = path.join(here, `motion-${mode}.tmp.mp4`), out = path.join(here, `motion-${mode}-master.mp4`);
  const ff = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', tmp], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise(r => ff.on('close', r));
  for (let i = 0; i < n; i++) {
    await page.evaluate(t => window.render(t), i / FPS);
    const buf = await stage.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  if (await done === 0) fs.renameSync(tmp, out);
  console.log(out, n, 'frames');
  await browser.close();
}
