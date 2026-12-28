import { execFileSync } from 'node:child_process';
import { investigate } from './agent.ts';
import { approve } from './approve.ts';
import { checkSite, type Result, type Site } from './check.ts';
import type { Model } from './llm.ts';
import type { Decision, Incident, Store } from './store.ts';
import { Workspace } from './workspace.ts';

// File names and titles only: old commits could contain secrets.
function recentCommits(repo: string): string {
  try {
    return execFileSync('git', ['log', '-5', '--stat', '--format=%n%h %s'], { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 2000);
  } catch {
    return 'Not available';
  }
}

export class Engine {
  sites: Site[];
  store: Store;
  working: number | null = null;
  private model: Model | null;
  private check: (site: Site) => Promise<Result>;

  constructor(sites: Site[], store: Store, model: Model | null, check: (site: Site) => Promise<Result> = checkSite) {
    this.sites = sites;
    this.store = store;
    this.model = model;
    this.check = check;
  }

  async round(): Promise<Result[]> {
    const results = await Promise.all(this.sites.map((s) => this.check(s)));
    for (const r of results) this.store.record(r);
    return results;
  }

  private repoOf(incident: Incident): string | undefined {
    return this.sites.find((s) => s.id === incident.site)?.repo;
  }

  // Handles every open incident that has no answer yet, so a restart carries on where it stopped.
  async repair(): Promise<void> {
    if (!this.model || this.working !== null) return;
    const waiting = this.store.incidents().filter((i) => i.resolvedAt === null && this.repoOf(i) && !this.store.fix(i.id));
    for (const incident of waiting.reverse()) {
      this.working = incident.id;
      try {
        await this.investigateOne(incident, this.repoOf(incident)!);
      } finally {
        this.working = null;
      }
    }
  }

  private async investigateOne(incident: Incident, repo: string) {
    const site = this.sites.find((s) => s.id === incident.site)!;
    const ws = new Workspace(repo);
    try {
      const report = `Address: ${site.url}\nProblem: ${incident.reason}\nStart of the page:\n${incident.page || '(nothing came back)'}\n\nLatest commits:\n${recentCommits(repo)}`;
      this.store.saveFix(incident.id, await investigate(ws, report, this.model!), Date.now());
    } finally {
      ws.dispose();
    }
  }

  decide(id: number, decision: Decision, seen: string): string | null {
    const incident = this.store.incidents().find((i) => i.id === id);
    const fix = this.store.fix(id);
    if (!incident || !fix || fix.status !== 'fix_ready') throw new Error('There is no fix to decide on');
    if (fix.decision) throw new Error(`This fix was already ${fix.decision}`);
    const repo = this.repoOf(incident);
    if (decision === 'approved' && !repo) throw new Error('This site has no code folder');
    const branch = decision === 'approved' ? approve(repo!, id, fix, seen) : null;
    this.store.decide(id, decision, branch);
    return branch;
  }

  view() {
    return {
      ai: this.model !== null,
      working: this.working,
      sites: this.sites.map(({ id, url, repo }) => ({ id, url, repair: Boolean(repo), checks: this.store.recent(id, 60) })),
      incidents: this.store.incidents().slice(0, 30).map(({ page, ...incident }) => {
        const fix = this.store.fix(incident.id);
        return { ...incident, repair: Boolean(this.repoOf({ ...incident, page })), fix: fix && { status: fix.status, cause: fix.cause, diff: fix.diff, digest: fix.digest, decision: fix.decision, branch: fix.branch } };
      }),
    };
  }
}
