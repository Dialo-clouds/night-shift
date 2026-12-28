import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Site } from '../src/check.ts';
import { Engine } from '../src/engine.ts';
import type { Model } from '../src/llm.ts';
import { makePracticeShop, servePracticeShop } from '../src/practice.ts';
import { dashboard } from '../src/server.ts';
import { Store } from '../src/store.ts';
import { project, scripted } from './helpers.ts';

const listen = async (t: TestContext, server: Server) => {
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const LINE = 'return ratings.reduce((sum, r) => sum + r, 0) / ratings.length;';
const goodFix = () => scripted(
  ['replace', { path: 'src/reviews.ts', find: LINE, put: `if (ratings.length === 0) return 0;\n  ${LINE}` }], ['finish', { cause: 'New products have no reviews yet.' }]);

async function setup(t: TestContext, model: Model | null, change: Partial<Site> = {}) {
  const repo = join(project(t, {}), 'shop');
  makePracticeShop(repo);
  const shop = await listen(t, servePracticeShop(repo));
  const store = new Store(':memory:');
  t.after(() => store.close());
  const engine = new Engine([{ id: 'shop', url: `${shop}/product/new-cap`, contains: '0.0/5', repo, ...change }], store, model);
  const base = await listen(t, dashboard(engine));
  const post = (data: object, headers: Record<string, string> = { origin: base }) =>
    fetch(`${base}/api/decide`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) });
  return { repo, engine, store, base, post };
}

test('break, find, fix, approve, merge, recover', async (t) => {
  let report = '';
  const script = goodFix();
  const { repo, engine, base, post } = await setup(t, (m, tools) => { report ||= String(m[1]?.content); return script(m, tools); });
  for (let i = 0; i < 3; i++) await engine.round();
  await engine.repair();
  assert.match(report, /NaN\/5[\s\S]*Tidy up ratings/);

  const { incidents: [incident] } = await (await fetch(`${base}/api/state`)).json() as ReturnType<Engine['view']>;
  assert.equal(incident!.fix!.status, 'fix_ready');
  assert.equal((await post({ incident: incident!.id, decision: 'approved', digest: 'old' })).status, 400);
  const sent = { incident: incident!.id, decision: 'approved', digest: incident!.fix!.digest };
  assert.deepEqual(await (await post(sent)).json(), { branch: 'night-shift/incident-1' });
  assert.match(await (await post(sent)).text(), /already approved/);

  // Approving alone must not change the live shop.
  assert.equal((await engine.round())[0]!.state, 'down');
  execFileSync('git', ['merge', '-q', '--ff-only', 'night-shift/incident-1'], { cwd: repo });
  await engine.round(); await engine.round();
  assert.ok(engine.store.incidents()[0]!.resolvedAt);
});

test('other websites cannot press approve', async (t) => {
  const { engine, base, post } = await setup(t, goodFix());
  for (let i = 0; i < 3; i++) await engine.round();
  await engine.repair();
  const sent = { incident: 1, decision: 'approved', digest: engine.store.fix(1)!.digest };
  assert.equal((await post(sent, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post(sent, {})).status, 403);
  assert.equal((await post(sent, { origin: base, 'content-type': 'text/plain' })).status, 403);
  const status = await new Promise((done, fail) => request(`${base}/api/state`, { headers: { host: 'evil.test' } }, (r) => { r.resume(); done(r.statusCode); }).on('error', fail).end());
  assert.equal(status, 403);
  assert.equal(engine.store.fix(1)!.decision, null);
});

test('code is never sent to the AI unless repair is on for that site', async (t) => {
  let asked = 0;
  const { engine } = await setup(t, async () => { asked++; throw new Error('no'); }, { repo: undefined });
  for (let i = 0; i < 3; i++) await engine.round();
  await engine.repair();
  assert.equal(engine.store.incidents().length, 1);
  assert.equal(asked, 0);
});

test('if the AI service fails, the incident is tried again later', async (t) => {
  let broken = true;
  const script = goodFix();
  const { engine } = await setup(t, (m, tools) => { if (broken) throw new Error('limit'); return script(m, tools); });
  for (let i = 0; i < 3; i++) await engine.round();
  await assert.rejects(engine.repair(), /limit/);
  assert.equal(engine.working, null);
  broken = false;
  await engine.repair();
  assert.equal(engine.store.fix(1)!.status, 'fix_ready');
});
