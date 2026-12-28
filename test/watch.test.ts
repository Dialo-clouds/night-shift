import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSite, type Result } from '../src/check.ts';
import { START, step } from '../src/incidents.ts';
import { Store } from '../src/store.ts';

const site = { id: 's', url: 'https://site.test/', contains: 'Welcome' };
const web = (page: () => Response, controls = true) => async (url: string) => {
  if (url === site.url) return page();
  if (!controls) throw new TypeError('fetch failed');
  return new Response(null, { status: 204 });
};
const offline = () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }); };

test('a working page is up', async () => assert.equal((await checkSite(site, web(() => new Response('Welcome')))).state, 'up'));
test('a server error is down', async () => assert.match((await checkSite(site, web(() => new Response('', { status: 500 })))).reason, /500/));
test('a blank page is down even with status 200', async () => assert.equal((await checkSite(site, web(() => new Response('')))).state, 'down'));
test('an unreachable site is down', async () => assert.match((await checkSite(site, web(offline))).reason, /ECONNREFUSED/));
test('our own lost connection blames nobody', async () => assert.equal((await checkSite(site, web(offline, false))).state, 'unknown'));

const play = (states: Result['state'][]) => {
  let track = START;
  return states.map((s) => { const r = step(track, s); track = r.track; return r.change; });
};
test('a blip opens nothing', () => assert.deepEqual(play(['down', 'down', 'up', 'down', 'down']), [null, null, null, null, null]));
test('three failures open one incident, two passes close it', () =>
  assert.deepEqual(play(['down', 'down', 'down', 'down', 'up', 'up', 'up']), [null, null, 'opened', null, null, 'resolved', null]));
test('unknown neither counts nor resets', () => assert.deepEqual(play(['down', 'down', 'unknown', 'down']), [null, null, null, 'opened']));

test('the store remembers incidents', () => {
  const store = new Store(':memory:');
  const say = (state: Result['state'], at: number) => store.record({ site: 's', at, ms: 1, state, reason: state === 'down' ? 'broken' : '' });
  [1, 2, 3].forEach((at) => say('down', at));
  assert.deepEqual(store.incidents().map((i) => [i.site, i.reason, i.openedAt, i.resolvedAt]), [['s', 'broken', 3, null]]);
  say('up', 4); say('up', 5);
  assert.equal(store.incidents()[0]?.resolvedAt, 5);
  store.close();
});
