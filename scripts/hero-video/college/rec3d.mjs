// Record one 3D play from the College app's sim with a virtual clock -> v3d/frames/<name>/NNNNN.jpg (30 fps).
//   node rec3d.mjs <name> <cam> '<result json>' [fieldPos] [maxFrames]
//   node rec3d.mjs bomb_chase low '{"kind":"complete","depth":"deep","yards":44}' 31
//   node rec3d.mjs td_bcast broadcast '{"kind":"run","yards":36,"gap":7}' 64
// cam = low (chase) | wide | broadcast | high. The sim runs in embed mode and is driven with the same messages the
// game page sends it (bsgm:setup / view / state / play); ../v3d/vt.js swaps the page's clock for a virtual one, so each
// screenshot is exactly 1/30 s after the last. Each take plays out differently: record again if one looks wrong.
import fs from 'node:fs';
import path from 'node:path';
import { chromium, CHROME, BASE, HERE, sleep } from './lib.mjs';
const [name, cam, resJson, fieldPos = '31', maxFrames = '420'] = process.argv.slice(2);
const res = JSON.parse(resJson);
const DPR = Number(process.env.DPR || 1.25), LEAD = 18;   // LEAD: pre-snap frames before the play is sent
// toSimTeam() for Oklahoma at home and Michigan away (white, with its colours on the helmet and numbers)
const HOME = { id: 'OU', name: 'Oklahoma', jersey: '#841617', num: '#ffffff', pants: '#e6e8ec', helmet: '#841617', stripe: '#ffffff' };
const AWAY = { id: 'MICH', name: 'Michigan', jersey: '#f4f1ea', num: '#00274c', pants: '#f4f1ea', helmet: '#00274c', stripe: '#ffcb05' };
const out = path.join(HERE, 'v3d', 'frames', name); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
// the GPU flags matter: without them headless Chrome has no WebGL context (or renders in software at seconds a frame)
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--enable-gpu', '--use-angle=metal', '--force-color-profile=srgb', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: DPR });
await ctx.addInitScript({ path: path.join(HERE, '..', 'v3d', 'vt.js') });
await ctx.addInitScript(() => { window.__msgs = []; window.addEventListener('message', e => { if (e.data && e.data.type) window.__msgs.push(e.data.type + (e.data.id != null ? ':' + e.data.id : '')); }); });
const page = await ctx.newPage();
page.on('pageerror', e => console.log('pageerror:', String(e).slice(0, 200)));
await page.goto(`${BASE}/chase-cam/index.html?embed=1&model=mh2&motion=2&speed=1.5&run=1.33&look=2`, { waitUntil: 'load', timeout: 120000 });
await page.waitForFunction(() => window.__msgs.some(m => m.startsWith('bsgm:ready')), null, { timeout: 180000 });
const pre = { fieldPos: Number(fieldPos), down: 1, toGo: 10, quarter: 1, clock: 900, homeScore: 0, awayScore: 0 };
await page.evaluate(([home, away, cam, pre]) => {
  postMessage({ type: 'bsgm:setup', home, away }, '*');
  postMessage({ type: 'bsgm:view', cam, lighting: 'day' }, '*');
  postMessage({ type: 'bsgm:state', possession: 'away', pre }, '*');
}, [HOME, AWAY, cam, pre]);
await page.addStyleTag({ content: '.hint,#hint{display:none!important}' });
await sleep(2500);
await page.evaluate(() => window.__vtStart());
let i = 0, doneAt = null;
for (;;) {
  if (i === LEAD) await page.evaluate(([pre, res]) => postMessage({ type: 'bsgm:play', id: 1, possession: 'away', pre, res }, '*'), [pre, res]);
  await page.evaluate(() => window.__vtStep(1000 / 30));
  await page.screenshot({ path: path.join(out, `${String(i).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 92 });
  if (doneAt === null && i > LEAD + 15 && await page.evaluate(() => window.__msgs.includes('bsgm:done:1'))) doneAt = i;
  i++;
  if ((doneAt !== null && i >= doneAt + 10) || i >= Number(maxFrames)) break;
}
console.log(name, 'DONE', i, 'frames');
await browser.close();
