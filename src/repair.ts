import { execFileSync } from 'node:child_process';
import { investigate, type Outcome } from './agent.ts';
import type { Model } from './llm.ts';
import { Workspace } from './workspace.ts';

// File names and titles only: old commits could contain secrets.
function recentCommits(repo: string): string {
  try {
    return execFileSync('git', ['log', '-5', '--stat', '--format=%n%h %s'], { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 2000);
  } catch {
    return 'Not available';
  }
}

export async function repairSite(repo: string, seen: { url: string; reason: string; page: string }, model: Model): Promise<Outcome> {
  const ws = new Workspace(repo);
  try {
    return await investigate(ws, `Address: ${seen.url}\nProblem: ${seen.reason}\nStart of the page:\n${seen.page || '(nothing came back)'}\n\nLatest commits:\n${recentCommits(repo)}`, model);
  } finally {
    ws.dispose();
  }
}
