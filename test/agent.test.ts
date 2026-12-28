import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { investigate, type Outcome } from '../src/agent.ts';
import { approve, digest } from '../src/approve.ts';
import { Workspace } from '../src/workspace.ts';
import { project, scripted } from './helpers.ts';

const FILES = {
  'package.json': '{"type":"module"}',
  '.env': 'SECRET=abc', '.env.local': 'SECRET=abc', 'keys/live.pem': 'abc',
  'src/add.ts': 'export const add = (a: number, b: number) => a - b;\n',
  'src/b.ts': 'export const b = 1;\n', 'src/c.ts': 'export const c = 1;\n', 'src/d.ts': 'export const d = 1;\n',
  'tests/add.test.ts': "import assert from 'node:assert/strict';\nimport { add } from '../src/add.ts';\nassert.equal(add(2, 2), 4);\n",
};
const open = (t: TestContext, files: Record<string, string> = FILES) => {
  const dir = project(t, files);
  const ws = new Workspace(dir);
  t.after(() => ws.dispose());
  return { dir, ws };
};

test('secrets are never copied or readable', (t) => {
  const { ws } = open(t);
  assert.ok(!ws.list().some((f) => /env|pem/.test(f)));
  assert.throws(() => ws.read('.env'), /off limits/);
  assert.throws(() => ws.read('../x.ts'), /outside/);
  assert.throws(() => ws.read('C:/Windows/win.ini'), /outside/);
});

test('edits are limited to a few code files and never tests', (t) => {
  const { dir, ws } = open(t);
  assert.throws(() => ws.replace('tests/add.test.ts', '4', '0'), /Tests cannot/);
  assert.throws(() => ws.replace('src/../tests/add.test.ts', '4', '0'), /Tests cannot/);
  assert.throws(() => ws.replace('package.json', 'module', 'x'), /Only code/);
  assert.throws(() => ws.replace('src/add.ts', 'number', 'x'), /2 times/);
  ws.replace('src/add.ts', 'a - b', '"$&"');
  assert.match(ws.read('src/add.ts'), /"\$&"/);
  ws.replace('src/b.ts', '1', '2'); ws.replace('src/c.ts', '1', '2');
  assert.throws(() => ws.replace('src/d.ts', '1', '2'), /at most 3/);
  assert.equal(readFileSync(join(dir, 'src/add.ts'), 'utf8'), FILES['src/add.ts']);
});

test('tested code cannot read outside files, write files or see our secrets', async (t) => {
  process.env.NIGHT_SHIFT_SECRET = 'abc';
  t.after(() => { delete process.env.NIGHT_SHIFT_SECRET; });
  const outside = JSON.stringify(join(project(t, { 'private.txt': 'abc' }), 'private.txt'));
  const { ws } = open(t, {
    'package.json': '{"type":"module"}',
    'tests/a.test.ts': `import assert from 'node:assert/strict'; import fs from 'node:fs'; import { spawnSync } from 'node:child_process';
      const denied = { code: 'ERR_ACCESS_DENIED' };
      assert.throws(() => fs.readFileSync(${outside}), denied);
      assert.throws(() => fs.writeFileSync('x.txt', 'x'), denied);
      assert.throws(() => spawnSync('git'), denied);
      assert.equal(process.env.NIGHT_SHIFT_SECRET, undefined);`,
  });
  const run = await ws.test();
  assert.ok(run.passed, run.output);
});

test('a real fix is handed over with its diff', async (t) => {
  const { ws } = open(t);
  const out = await investigate(ws, '2 + 2 shows 0', scripted(
    ['read_file', { path: 'src/add.ts' }], ['replace', { path: 'src/add.ts', find: 'a - b', put: 'a + b' }], ['finish', { cause: 'It subtracted.' }]));
  assert.equal(out.status, 'fix_ready');
  assert.doesNotMatch(out.diff, /warning/);
  assert.match(out.diff, /-.*a - b[\s\S]*\+.*a \+ b/);
});

test('claiming success is not enough', async (t) => {
  const { ws } = open(t);
  const model = scripted(['finish', { cause: 'done' }], ['replace', { path: 'src/add.ts', find: 'a - b', put: 'a * 0' }], ['finish', { cause: 'done' }]);
  const out = await investigate(ws, 'broken', model);
  assert.equal(out.status, 'gave_up');
  assert.match(model.answers[0]!, /Nothing has been changed/);
  assert.match(model.answers[2]!, /tests fail/);
});

test('an answer without a tool is asked for again', async (t) => {
  const { ws } = open(t);
  const next = scripted(['not_code', { cause: 'x' }]);
  let first = true;
  const out = await investigate(ws, 'x', async (messages, tools) => {
    if (!first) return next(messages, tools);
    first = false;
    return { message: { role: 'assistant', content: 'I found it.' }, tokens: 5 };
  });
  assert.deepEqual([out.status, out.steps], ['not_code', 2]);
});

test('a small project is shown at the start, without its secrets', async (t) => {
  const { ws } = open(t);
  let first = '';
  const next = scripted(['give_up', { cause: 'x' }]);
  await investigate(ws, 'x', (m, tools) => { first = String(m[1]?.content); return next(m, tools); });
  assert.match(first, /=== src\/add\.ts ===[\s\S]*a - b/);
  assert.doesNotMatch(first, /SECRET=/);
});

test('a half-finished edit is never handed over', async (t) => {
  const { ws } = open(t);
  const call = (id: string, name: string, args: object) => ({ id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
  let turn = 0;
  const out = await investigate(ws, 'x', async () => ({ tokens: 1, message: { role: 'assistant', content: null, tool_calls: turn++ ? [call('d', 'give_up', { cause: 'x' })] : [
    call('a', 'replace', { path: 'src/add.ts', find: 'a - b', put: 'a + b' }), call('b', 'replace', { path: 'src/b.ts', find: 'missing', put: 'x' }), call('c', 'finish', { cause: 'x' })] } }));
  assert.equal(out.status, 'gave_up');
});

test('it stops after a fixed number of steps', async (t) => {
  const { ws } = open(t);
  const out = await investigate(ws, 'x', scripted(...Array.from({ length: 50 }, () => ['list_files', {}] as [string, Record<string, string>])));
  assert.deepEqual([out.status, out.steps], ['gave_up', 18]);
});

test('approval makes a branch and leaves main and open work alone', (t) => {
  const dir = project(t, { 'src/add.ts': 'a - b\n', 'notes.txt': 'old\n' });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  git('add', '.'); git('commit', '-q', '-m', 'start');
  writeFileSync(join(dir, 'notes.txt'), 'unsaved work\n');
  const main = git('rev-parse', 'main');
  const fix = (before: string): Outcome => ({ status: 'fix_ready', cause: 'It subtracted.', diff: '', steps: 1, tokens: 1, files: [{ path: 'src/add.ts', before, after: 'a + b\n' }] });

  assert.throws(() => approve(dir, 1, fix('a - b\n'), 'wrong code'), /not the version/);
  const stale = fix('something else\n');
  assert.throws(() => approve(dir, 2, stale, digest(stale.files)), /has changed since/);
  assert.equal(git('branch', '--list', 'night-shift/*'), '');

  const good = fix('a - b\n');
  const branch = approve(dir, 3, good, digest(good.files));
  assert.equal(git('show', `${branch}:src/add.ts`), 'a + b');
  assert.equal(git('rev-parse', 'main'), main);
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'unsaved work\n');
});
