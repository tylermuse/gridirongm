// Bundles the spike against the real engine (tsconfig "@/..." paths) and runs it.
//   node scripts/college-spike/build.mjs            -> Node run, writes scripts/college-spike/out/results.json
//   node scripts/college-spike/build.mjs --browser  -> also writes out/browser.html (IndexedDB timing in a real browser)
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const outDir = path.join(here, 'out');
fs.mkdirSync(outDir, { recursive: true });
const common = { bundle: true, absWorkingDir: root, tsconfig: path.join(root, 'tsconfig.json'), logLevel: 'warning', define: { 'process.env.NODE_ENV': '"production"' } };

await build({ ...common, entryPoints: [path.join(here, 'run-node.ts')], platform: 'node', format: 'esm', outfile: path.join(outDir, 'spike.node.mjs'), banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" } });
// What-if: change the hardcoded possessions-per-team constant in the BUNDLE only. src/ is never edited.
const poss = process.argv.find(a => a.startsWith('--possessions='))?.split('=')[1];
if (poss) {
  const plugin = { name: 'possessions', setup(b) { b.onLoad({ filter: /src\/lib\/engine\/simulate\.ts$/ }, args => {
    const src = fs.readFileSync(args.path, 'utf8'); const needle = 'const possessions = 9;';
    if (!src.includes(needle)) throw new Error('possessions constant not found in simulate.ts');
    return { contents: src.replace(needle, `const possessions = ${Number(poss)};`), loader: 'ts' };
  }); } };
  const f = path.join(outDir, `spike.node.p${poss}.mjs`);
  await build({ ...common, plugins: [plugin], entryPoints: [path.join(here, 'run-node.ts')], platform: 'node', format: 'esm', outfile: f, banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" } });
  const r = spawnSync(process.execPath, [f, outDir], { stdio: 'inherit', cwd: root, env: { ...process.env, SPIKE_POSSESSIONS: poss } });
  process.exit(r.status ?? 1);
}
if (process.argv.includes('--browser') && fs.existsSync(path.join(here, 'run-browser.ts'))) {
  await build({ ...common, entryPoints: [path.join(here, 'run-browser.ts')], platform: 'browser', format: 'iife', outfile: path.join(outDir, 'spike.browser.js') });
  const js = fs.readFileSync(path.join(outDir, 'spike.browser.js'), 'utf8').replace(/<\/script/g, '<\\/script');
  fs.writeFileSync(path.join(outDir, 'browser.html'), `<!doctype html><meta charset="utf-8"><title>college spike</title><pre id="out">running…</pre><script>${js}</script>`);
}
if (!process.argv.includes('--no-run')) {
  const r = spawnSync(process.execPath, ['--max-old-space-size=12000', path.join(outDir, 'spike.node.mjs'), outDir], { stdio: 'inherit', cwd: root });
  process.exit(r.status ?? 1);
}
