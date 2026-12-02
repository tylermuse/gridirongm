#!/usr/bin/env node
/**
 * Copies the 3D chase-cam sim into another app's public folder.
 *
 *   node scripts/sync-chase-cam.mjs apps/bs-college-football
 *
 * The sim (public/chase-cam, a standalone page driven over postMessage by
 * LiveSim3D in @bs/sport-football) has to be served from the same origin as
 * the app that embeds it, so every app that shows it needs its own copy under
 * its public/ folder. The copy is a build product: it is gitignored
 * (apps/<app>/public/chase-cam), and public/chase-cam at the repo root stays
 * the only source. Run this from the app's `predev` and `prebuild` scripts.
 *
 * The cache-busting SIM_BUILD constant lives in LiveSim3D
 * (packages/sport-football/src/components/LiveSim3D.tsx), so every app requests
 * the same build of the sim.
 */
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'public', 'chase-cam');
const appArg = process.argv[2];

if (!appArg) {
  console.error('Usage: node scripts/sync-chase-cam.mjs <app folder, e.g. apps/bs-college-football>');
  process.exit(1);
}
const appDir = path.resolve(root, appArg);
const appsDir = path.join(root, 'apps') + path.sep;
if (!appDir.startsWith(appsDir) || !existsSync(appDir)) {
  console.error(`sync-chase-cam: ${appArg} is not an existing folder under apps/.`);
  process.exit(1);
}
if (!existsSync(path.join(source, 'index.html'))) {
  console.error(`sync-chase-cam: ${path.relative(root, source)}/index.html is missing, nothing to copy.`);
  process.exit(1);
}

const target = path.join(appDir, 'public', 'chase-cam');
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });

const size = (dir) => readdirSync(dir, { withFileTypes: true }).reduce(
  (sum, e) => sum + (e.isDirectory() ? size(path.join(dir, e.name)) : statSync(path.join(dir, e.name)).size), 0);
console.log(`sync-chase-cam: copied ${(size(target) / 1048576).toFixed(1)} MB to ${path.relative(root, target)}`);
