import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';

const SKIP = new Set(['node_modules', '.git', '.next', '.vercel', 'dist', 'build', 'data']);
const SECRET = /(^|\/)(\.env[^/]*|\.npmrc|id_rsa[^/]*|[^/]*\.(pem|key|p12|pfx|jks|keystore))$/i;
const TESTS = /(^|\/)(tests?|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/i;
const EDITABLE = /\.(ts|tsx|js|jsx|mjs|css)$/i;
const MAX_FILE = 60_000;
export const MAX_FILES_CHANGED = 3;

export type TestRun = { passed: boolean; output: string };

// A private copy of a project. The AI only ever sees and changes this copy.
export class Workspace {
  root: string;
  private box: string;
  private originals = new Map<string, string>();

  constructor(source: string) {
    this.box = realpathSync(mkdtempSync(join(tmpdir(), 'night-shift-')));
    this.root = join(this.box, 'after');
    const from = realpathSync(source);
    cpSync(from, this.root, {
      recursive: true,
      // Links could point outside the project, so none are copied.
      dereference: false,
      filter: (path) => {
        const rel = relative(from, path).split(sep).join('/');
        if (!rel) return true;
        if (rel.split('/').some((part) => SKIP.has(part)) || SECRET.test(rel)) return false;
        const info = statSync(path, { throwIfNoEntry: false });
        return info !== undefined && realpathSync(path) === path;
      },
    });
  }

  private locate(path: string): { full: string; rel: string } {
    const full = resolve(this.root, path);
    const rel = relative(this.root, full).split(sep).join('/');
    if (!rel || rel.startsWith('..') || /^[a-z]:/i.test(rel)) throw new Error('That path is outside the project');
    if (SECRET.test(rel)) throw new Error('Secret files are off limits');
    return { full, rel };
  }

  list(): string[] {
    return readdirSync(this.root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(this.root, join(e.parentPath, e.name)).split(sep).join('/'))
      .sort();
  }

  read(path: string): string {
    const { full } = this.locate(path);
    if (statSync(full).size > MAX_FILE) throw new Error('File is too big to read');
    return readFileSync(full, 'utf8');
  }

  search(text: string): string {
    if (text.length < 2) throw new Error('Search for at least 2 characters');
    const hits: string[] = [];
    for (const path of this.list()) {
      let body: string;
      try { body = this.read(path); } catch { continue; }
      body.split('\n').forEach((line, i) => { if (line.includes(text)) hits.push(`${path}:${i + 1}: ${line.trim().slice(0, 160)}`); });
    }
    return hits.slice(0, 40).join('\n') || 'No matches';
  }

  replace(path: string, find: string, put: string): void {
    const { full, rel } = this.locate(path);
    if (TESTS.test(rel)) throw new Error('Tests cannot be changed');
    if (!EDITABLE.test(rel)) throw new Error('Only code files can be changed');
    const body = this.read(rel);
    const count = find ? body.split(find).length - 1 : 0;
    if (count !== 1) throw new Error(`The text to replace must appear exactly once, but it appears ${count} times`);
    if (!this.originals.has(rel) && this.originals.size >= MAX_FILES_CHANGED) throw new Error(`A fix may change at most ${MAX_FILES_CHANGED} files`);
    if (!this.originals.has(rel)) this.originals.set(rel, body);
    // A function here stops "$&" in the new text from being treated as a pattern.
    writeFileSync(full, body.replace(find, () => put));
  }

  changes(): { path: string; before: string; after: string }[] {
    return [...this.originals]
      .map(([path, before]) => ({ path, before, after: this.read(path) }))
      .filter((c) => c.before !== c.after);
  }

  async diff(): Promise<string> {
    const parts: string[] = [];
    for (const { path, before, after } of this.changes()) {
      const files = { a: before, b: after };
      for (const [side, body] of Object.entries(files)) {
        const target = join(this.box, 'diff', side, path);
        mkdirSync(join(target, '..'), { recursive: true });
        writeFileSync(target, body);
      }
      const out = await run('git', ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--no-prefix', '--', `a/${path}`, `b/${path}`], join(this.box, 'diff'));
      parts.push(out.output);
    }
    return parts.join('\n');
  }

  // Runs one file at a time with no secrets, no writes and no reads outside the copy.
  // Node cannot block network access here, so only point this at code you trust.
  async test(files?: string[]): Promise<TestRun> {
    const list = files ?? this.list().filter((f) => /\.test\.(ts|js|mjs)$/.test(f));
    if (!list.length) return { passed: false, output: 'This project has no tests' };
    const runs = await Promise.all(list.map((file) =>
      run(process.execPath, ['--permission', `--allow-fs-read=${this.root}${sep}*`, '--test-reporter=spec', this.locate(file).full], this.root)));
    return {
      passed: runs.every((r) => r.code === 0),
      output: runs.filter((r) => r.code !== 0).map((r) => r.output.slice(0, 3000)).join('\n') || 'All tests passed',
    };
  }

  dispose() { rmSync(this.box, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}

function run(command: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  const { PATH, Path, SystemRoot, TEMP, TMP } = process.env;
  const env = Object.fromEntries(Object.entries({ PATH: PATH ?? Path, SystemRoot, TEMP, TMP }).filter(([, v]) => v)) as Record<string, string>;
  return new Promise((done) => {
    execFile(command, args, { cwd, env: env as NodeJS.ProcessEnv, timeout: 20_000, maxBuffer: 1_000_000, windowsHide: true }, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
      done({ code, output: `${stdout}${stderr}${error?.killed ? '\nStopped after 20 seconds' : ''}` });
    });
  });
}
