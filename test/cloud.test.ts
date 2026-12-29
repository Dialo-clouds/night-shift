import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { turn, type Send } from '../src/cloud.ts';
import { makePracticeShop } from '../src/practice.ts';
import { project, scripted } from './helpers.ts';

const LINE = 'return ratings.reduce((sum, r) => sum + r, 0) / ratings.length;';
const good = () => scripted(['replace', { path: 'src/reviews.ts', find: LINE, put: `if (ratings.length === 0) return 0;\n  ${LINE}` }], ['finish', { cause: 'No reviews yet.' }]);
const job = { incident: 'k17abc', site: 'shop', url: 'https://shop.test/', reason: 'NaN', page: 'NaN/5' };

test('the PC repairs, uploads, and saves a branch only for the approved version', async (t) => {
  const dir = project(t, {});
  const repo = join(dir, 'shop'); makePracticeShop(repo);
  const sites = [{ id: 'shop', url: '', contains: '', repo }];
  const model = good();
  let next: object = { investigate: [job], approved: [] };
  let online = false;
  const sent: [string, Record<string, unknown>][] = [];
  const send: Send = async (path, body) => {
    if (path === '/worker/next') return next;
    if (!online) throw new Error('offline');
    sent.push([path, body as Record<string, unknown>]);
    return { ok: true };
  };
  const go = () => turn(sites, send, model, join(dir, 'fixes'));
  const branches = () => execFileSync('git', ['branch', '--list', 'night-shift/*'], { cwd: repo, encoding: 'utf8' }).trim();
  t.mock.method(console, 'error', () => {}); t.mock.method(console, 'log', () => {});

  await assert.rejects(go(), /offline/);
  online = true;
  await go(); // The script has no answers left, so this only passes if the saved work was reused.
  const [path, up] = sent[0]!;
  assert.deepEqual([path, up.status], ['/worker/fix', 'fix_ready']);
  assert.ok(!('files' in up));

  next = { investigate: [], approved: [{ incident: job.incident, digest: 'other version' }] };
  await go();
  assert.equal(branches(), '');
  next = { investigate: [], approved: [{ incident: job.incident, digest: up.digest }] };
  await go();
  assert.equal(branches(), 'night-shift/incident-k17abc');
  assert.deepEqual(sent.at(-1), ['/worker/branch', { incident: job.incident, branch: 'night-shift/incident-k17abc' }]);
});

test('a site with no folder here, or a strange number, is never worked on', async (t) => {
  const model = scripted();
  const send: Send = async () => ({ investigate: [job], approved: [] });
  await turn([{ id: 'shop', url: '', contains: '' }], send, model, join(project(t, {}), 'f'));
  await assert.rejects(turn([{ id: 'shop', url: '', contains: '', repo: '.' }], async () => ({ investigate: [{ ...job, incident: '../../x' }], approved: [] }), model, join(project(t, {}), 'f')), /Strange/);
  assert.deepEqual(model.answers, []);
});
