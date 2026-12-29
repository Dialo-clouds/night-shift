import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import type { Outcome } from './agent.ts';

// A short code for the exact change. Approving needs the code of the version the person read.
export function digest(files: Outcome['files']): string {
  return createHash('sha256').update(JSON.stringify(files.map((f) => [f.path, f.before, f.after]))).digest('hex');
}

const same = (a: string, b: string) => a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n');

// Saves an approved fix as a new branch. It never touches the open working folder, main, or the live site.
export function approve(repo: string, incident: number | string, fix: Outcome, seen: string): string {
  if (fix.status !== 'fix_ready' || !fix.files.length) throw new Error('There is no fix to approve');
  if (seen !== digest(fix.files)) throw new Error('This is not the version you were shown');
  const branch = `night-shift/incident-${incident}`;
  const box = mkdtempSync(join(tmpdir(), 'night-shift-approve-'));
  const tree = join(box, 'tree');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  git(repo, 'worktree', 'add', '-q', '-b', branch, tree, 'HEAD');
  let saved = false;
  try {
    for (const { path, before, after } of fix.files) {
      const full = resolve(tree, path);
      if (relative(tree, full).startsWith('..')) throw new Error('That path is outside the project');
      if (!same(readFileSync(full, 'utf8'), before)) throw new Error(`${path} has changed since the fix was written`);
      writeFileSync(full, after);
    }
    git(tree, 'add', '--', ...fix.files.map((f) => f.path));
    git(tree, 'commit', '-q', '-m', `Fix incident ${incident}`, '-m', fix.cause);
    saved = true;
    return branch;
  } finally {
    git(repo, 'worktree', 'remove', '--force', tree);
    if (!saved) git(repo, 'branch', '-D', branch);
    rmSync(box, { recursive: true, force: true });
  }
}
