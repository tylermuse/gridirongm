// Re-capture the UI cut-outs in assets/ (3x PNGs + sizes.js) from a throwaway guest league.
//   node capture.mjs league nil live week rec portal      (in this order; each step can also be run on its own)
// league: start a Michigan league          nil: the NIL split card, before and after "+5%" on the portal pot
// live:   score row + Call the Play         week: sim one week (so the board has a week of history and fresh points)
// rec:    six recruiting-board rows + the first one opened     portal: sim to the portal window, five portal rows
// Columns and widths are narrowed with injected CSS so each cut-out fits the video; nothing else is changed.
import fs from 'node:fs';
import path from 'node:path';
import { open, BASE, HERE, sleep } from './lib.mjs';
const steps = process.argv.slice(2);
const PROGRAM = process.env.PROGRAM || 'mich';
const RECRUIT = process.env.RECRUIT;   // the prospect to work and open; default: the first on the board
const OUT = process.env.OUT || path.join(HERE, 'assets');
const sizesFile = path.join(OUT, 'sizes.js');
fs.mkdirSync(OUT, { recursive: true });
const sizes = fs.existsSync(sizesFile) ? JSON.parse(fs.readFileSync(sizesFile, 'utf8').replace(/^window\.SIZES=/, '').replace(/;\s*$/, '')) : {};
const { ctx, page } = await open();
const CSS = `nextjs-portal{display:none!important} *{caret-color:transparent!important}
  button.text-left[aria-expanded]>span:nth-child(4){flex:0 0 100%!important}
  .cut-portal th:nth-child(n+5):nth-child(-n+7),.cut-portal td:nth-child(n+5):nth-child(-n+7){display:none!important}`;
const go = async p => { await page.goto(`${BASE}${p}`, { waitUntil: 'networkidle' }); await page.addStyleTag({ content: CSS }); await sleep(900); };
const snap = async (loc, name) => {
  await loc.scrollIntoViewIfNeeded(); await page.mouse.move(5, 5); await sleep(300);
  const b = await loc.boundingBox(); await loc.screenshot({ path: path.join(OUT, `${name}.png`) });
  sizes[name] = [Math.round(b.width), Math.round(b.height)]; console.log(name, sizes[name].join('x'));
};
const idle = () => page.waitForFunction(() => !document.querySelector('button[aria-busy=true]'), null, { timeout: 600000 });

for (const step of steps) {
  if (step === 'league') {
    await go(`/?program=${PROGRAM}`);
    await page.getByRole('button', { name: /Start league/i }).first().click();
    await page.waitForURL(/\/league/, { timeout: 60000 }); await sleep(3000);
  }
  if (step === 'nil') {   // week 1 only: the split locks once the season starts
    await go('/league/nil');
    const section = page.locator('section', { has: page.getByRole('heading', { name: /This year.s split/i }) }).first();
    await section.evaluate(el => { el.style.width = '600px'; });
    const cardEl = section.locator('xpath=./*[contains(@class,"rounded") and .//button]').first();
    await snap(cardEl, 'nil');
    const pot = cardEl.locator('li').nth(1);   // the transfer portal pot
    await pot.locator('button', { hasText: '+5%' }).click(); await sleep(900);
    await snap(cardEl, 'nil_after');
    await pot.locator('button', { hasText: '−5%' }).click(); await sleep(900);   // put the split back
  }
  if (step === 'live') {   // Live Coach is on by default, so the first snap brings up Call the Play
    await go('/league/live');
    const kick = page.getByRole('button', { name: /Kick Off/ });   // the Pregame Show's button
    if (await kick.count()) await kick.first().click();
    const call = page.locator('div.bg-purple-600:visible', { hasText: 'Call the Play' }).first().locator('xpath=..');
    await call.waitFor({ timeout: 180000 }); await sleep(1200);
    await snap(call, 'callplay');
    const deep = await call.getByRole('button', { name: /Deep Shot/ }).boundingBox(), box = await call.boundingBox();
    console.log('Deep Shot centre in the card:', Math.round(deep.x + deep.width / 2 - box.x), Math.round(deep.y + deep.height / 2 - box.y), '(the tap point in motion.html, S1)');
    await snap(page.locator('div.rounded-t-xl.overflow-hidden > div.flex.items-stretch').first(), 'scoreboard');   // the score row only
  }
  if (step === 'week') {   // work one prospect by hand, let auto-recruit spend the rest, then sim the week
    await go('/league/recruits');
    const first = page.locator('button.text-left[aria-expanded]').first();
    await first.waitFor(); await first.click(); await sleep(400);
    const row = first.locator('xpath=..');
    for (const label of [/^Scout \(/, /^Scout \(/, /^Scout \(/, /^Offer \(/, /^Contact \(/]) {
      const b = row.getByRole('button', { name: label });
      if (await b.count() && await b.first().isEnabled()) { await b.first().click(); await sleep(700); }
    }
    console.log('worked', (await first.innerText()).split('\n')[0], '(pass his name as RECRUIT to the rec step)');
    const auto = page.getByRole('button', { name: /Auto-recruit this week/ });
    if (await auto.isEnabled()) { await auto.click(); await sleep(1500); }
    await page.getByRole('button', { name: /^Sim Week \d+/ }).first().click(); await sleep(1500); await idle(); await sleep(1500);
  }
  if (step === 'rec') {
    await go('/league/recruits');
    const all = page.locator('div.border-t', { has: page.locator(':scope > button.text-left[aria-expanded]') });
    await all.first().waitFor();
    const mine = RECRUIT ? all.filter({ hasText: RECRUIT }).first() : all.first();
    const name = RECRUIT || (await mine.innerText()).split('\n')[0].trim();
    await all.first().locator('xpath=..').evaluate(el => { el.style.width = '700px'; }); await sleep(300);
    await snap(mine, 'rec0');
    const others = all.filter({ hasNotText: name });
    for (let i = 0; i < 5; i++) await snap(others.nth(i), `rec${i + 1}`);
    await mine.locator(':scope > button').click(); await sleep(400);
    await snap(mine, 'rec0_open');
  }
  if (step === 'portal') {
    for (let i = 0; i < 40; i++) {   // press the top bar's button until the portal window is open
      await go('/league/portal');
      if (await page.getByRole('button', { name: /Offer a spot/ }).count()) break;
      const b = page.getByRole('button', { name: /^(Sim Season|Play next round|Continue)$/ }).first();
      console.log('press', (await b.innerText()).trim());
      await b.click(); await sleep(1500); await idle(); await sleep(1200);
    }
    const table = page.locator('table', { has: page.getByRole('button', { name: /Offer a spot/ }) }).first();
    await table.evaluate(el => { el.classList.add('cut-portal'); el.parentElement.style.width = '640px'; }); await sleep(400);
    const rows = table.locator('tbody tr', { has: page.getByRole('button', { name: /Offer a spot/ }) });
    for (let i = 0; i < 5; i++) await snap(rows.nth(i), `portal${i}`);
  }
}
fs.writeFileSync(sizesFile, `window.SIZES=${JSON.stringify(sizes)};\n`);
await ctx.close();
