import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Outcome } from './agent.ts';
import { approve, digest } from './approve.ts';
import { groq, type Model } from './llm.ts';
import { repairSite } from './repair.ts';
import type { Site } from './check.ts';

type Job = { incident: string; site: string; url: string; reason: string; page: string };
type Next = { investigate: Job[]; approved: { incident: string; digest: string }[] };
export type Send = (path: string, body: object) => Promise<unknown>;

export function sender(base: string, secret: string): Send {
  return async (path, body) => {
    const res = await fetch(base + path, {
      method: 'POST', headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Night Shift online answered ${res.status}`);
    return res.json();
  };
}

// The online part names a site, never a folder. Only folders listed on this computer can be touched.
export async function turn(sites: Site[], send: Send, model: Model, folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const { investigate, approved } = await send('/worker/next', {}) as Next;
  const file = (incident: string) => {
    if (!/^[a-z0-9]+$/i.test(incident)) throw new Error('Strange incident number');
    return join(folder, `${incident}.json`);
  };
  const saved = (incident: string) => {
    try { return JSON.parse(readFileSync(file(incident), 'utf8')) as { site: string; outcome: Outcome }; } catch { return null; }
  };
  const repoOf = (name: string) => sites.find((s) => s.id === name)?.repo;

  for (const a of approved) {
    const work = saved(a.incident);
    const repo = work && repoOf(work.site);
    if (!work || !repo) { console.error(`Approved fix ${a.incident} is not on this computer`); continue; }
    try {
      const branch = approve(repo, a.incident, work.outcome, a.digest);
      await send('/worker/branch', { incident: a.incident, branch });
      console.log(`Saved approved fix on ${branch}`);
    } catch (error) { console.error(`Could not save fix ${a.incident}:`, (error as Error).message); }
  }
  for (const job of investigate) {
    const repo = repoOf(job.site);
    if (!repo) continue;
    // Kept on disk first, so a lost connection never means paying for the same work twice.
    let work = saved(job.incident);
    if (!work) {
      work = { site: job.site, outcome: await repairSite(repo, job, model) };
      writeFileSync(file(job.incident), JSON.stringify(work));
    }
    const { status, cause, diff, files } = work.outcome;
    await send('/worker/fix', { incident: job.incident, status, cause, diff, digest: digest(files) });
  }
}

if (import.meta.main) {
  const { NIGHT_SHIFT_URL, WORKER_SECRET, GROQ_API_KEY, GROQ_MODEL } = process.env;
  if (!NIGHT_SHIFT_URL?.startsWith('https://') || !WORKER_SECRET || !GROQ_API_KEY) { console.error('Set NIGHT_SHIFT_URL, WORKER_SECRET and GROQ_API_KEY in .env first.'); process.exit(1); }
  const sites = JSON.parse(readFileSync(new URL('../sites.json', import.meta.url), 'utf8')) as Site[];
  const send = sender(NIGHT_SHIFT_URL, WORKER_SECRET);
  const model = groq(GROQ_API_KEY, GROQ_MODEL || 'openai/gpt-oss-120b');
  const loop = async () => {
    await turn(sites, send, model, fileURLToPath(new URL('../data/fixes', import.meta.url))).catch((e: Error) => console.error(e.message));
    setTimeout(loop, 60_000);
  };
  console.log('Waiting for work from Night Shift online.');
  void loop();
}
