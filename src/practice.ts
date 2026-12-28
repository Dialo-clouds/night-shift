import { execFile, execFileSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA, run } from './run.ts';

// A small shop with a real fault in its latest commit, so the whole journey can be seen safely.
export function makePracticeShop(repo: string) {
  if (existsSync(repo)) return;
  cpSync(fileURLToPath(new URL('../bench/shop', import.meta.url)), repo, { recursive: true });
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Practice', '-c', 'user.email=practice@example.com', ...args], { cwd: repo, stdio: 'ignore', windowsHide: true });
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'Open the shop');
  const file = join(repo, 'src/reviews.ts');
  writeFileSync(file, readFileSync(file, 'utf8').replace(/ {2}if \(ratings\.length === 0\) return 0;\r?\n/, ''));
  git('commit', '-q', '-am', 'Tidy up ratings');
}

const RENDER = `const { handle } = await import('./src/server.ts');
const shop = [{ id: 'new-cap', name: 'New cap', price: 500000, ratings: [] }, { id: 'cloth', name: 'Blue cloth', price: 1200000, ratings: [5, 4] }];
console.log(JSON.stringify(handle(shop, process.argv[1])));`;

// Each visit runs the code as it is on disk now, so a merged fix shows up straight away.
export function servePracticeShop(repo: string) {
  return createServer((req, res) => {
    execFile(process.execPath, ['--input-type=module', '-e', RENDER, '--', req.url ?? '/'], { cwd: repo, windowsHide: true, timeout: 10_000 }, (error, out, err) => {
      const page = error ? { status: 500, body: err } : JSON.parse(out) as { status: number; body: string };
      res.writeHead(page.status, { 'content-type': 'text/plain; charset=utf-8' }).end(page.body);
    });
  });
}

if (import.meta.main) {
  const repo = join(DATA, 'practice-shop');
  makePracticeShop(repo);
  servePracticeShop(repo).listen(4601, '127.0.0.1');
  run([{ id: 'practice-shop', url: 'http://127.0.0.1:4601/product/new-cap', contains: '0.0/5', repo }], 'practice.db', 4602, 5_000);
}
