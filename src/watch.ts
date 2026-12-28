import { mkdirSync, readFileSync } from 'node:fs';
import { checkSite, type Site } from './check.ts';
import { Store } from './store.ts';

const EVERY = 60_000;
const sites = JSON.parse(readFileSync(new URL('../sites.json', import.meta.url), 'utf8')) as Site[];
mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
const store = new Store(process.env.DB_PATH ?? new URL('../data/night-shift.db', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));

async function round() {
  for (const r of await Promise.all(sites.map((s) => checkSite(s)))) {
    const change = store.record(r);
    console.log(`${new Date(r.at).toISOString()} ${r.state.padEnd(7)} ${r.site.padEnd(13)} ${r.ms} ms ${r.reason}${change ? `  << incident ${change}` : ''}`);
  }
}

await round();
if (process.argv.includes('--once')) store.close();
else {
  // Wait for each round to finish, so a slow network never stacks rounds up.
  const loop = async () => { await round().catch((e) => console.error('round failed', e)); setTimeout(loop, EVERY); };
  setTimeout(loop, EVERY);
}
