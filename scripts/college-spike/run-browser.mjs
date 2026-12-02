// Serves out/browser.html on a local port, opens it in headless Chrome with a throwaway profile,
// waits for the page to POST its results, writes out/results.browser.json and exits.
//   node scripts/college-spike/build.mjs --browser --no-run && node scripts/college-spike/run-browser.mjs
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
const chromeBin = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = fs.mkdtempSync(path.join(process.env.SPIKE_TMP ?? os.tmpdir(), 'college-spike-chrome-'));
let chrome;
const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = ''; req.on('data', d => { body += d; }); req.on('end', () => {
      res.end('ok');
      const du = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? du(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
      const parsed = JSON.parse(body);
      const idb = path.join(profile, 'Default', 'IndexedDB');
      parsed.indexedDbFolderOnDiskMB = fs.existsSync(idb) ? Math.round(du(idb) / 10485.76) / 100 : null;
      fs.writeFileSync(path.join(out, 'results.browser.json'), JSON.stringify(parsed, null, 1));
      console.log(JSON.stringify(parsed, null, 1));
      chrome?.kill(); server.close(); setTimeout(() => { fs.rmSync(profile, { recursive: true, force: true }); process.exit(0); }, 1500);
    });
  } else { res.setHeader('content-type', 'text/html'); res.end(fs.readFileSync(path.join(out, 'browser.html'))); }
});
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}/?seasons=${process.env.SEASONS ?? 20}`;
  chrome = spawn(chromeBin, ['--headless=new', '--no-first-run', '--disable-extensions', `--user-data-dir=${profile}`, url], { stdio: 'ignore' });
  setTimeout(() => { console.error('timed out'); chrome.kill(); process.exit(1); }, 15 * 60 * 1000).unref();
});
