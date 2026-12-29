import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from '../convex/_generated/api';
import schema from '../convex/schema';

const SECRET = 'a'.repeat(40);
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout'] }); vi.stubEnv('OWNER_ID', 'owner_1'); vi.stubEnv('WORKER_SECRET', SECRET); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function world() {
  const t = convexTest(schema, import.meta.glob('../convex/**/*.*s'));
  await t.mutation(internal.monitor.saveSite, { name: 'shop', url: 'https://shop.test/', contains: 'Hi', repair: true });
  await t.mutation(internal.monitor.saveSite, { name: 'blog', url: 'https://blog.test/', contains: '', repair: false });
  const web = (status: number) => vi.stubGlobal('fetch', async () => new Response('Hi', { status }));
  const rounds = async (n: number, status: number) => { web(status); for (let i = 0; i < n; i++) await t.action(internal.monitor.run, {}); };
  const door = async (path: string, body: object, auth = `Bearer ${SECRET}`) => {
    const res = await t.fetch(path, { method: 'POST', headers: { authorization: auth }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const owner = t.withIdentity({ subject: 'owner_1' });
  return { t, rounds, door, owner };
}
const fix = { status: 'fix_ready', cause: 'A slip.', diff: '-a\n+b', digest: 'd1' };

test('three bad checks open one incident and two good ones close it', async () => {
  const { rounds, owner } = await world();
  await rounds(2, 500);
  expect((await owner.query(api.app.overview, {})).incidents).toHaveLength(0);
  await rounds(3, 500);
  expect((await owner.query(api.app.overview, {})).incidents.map((i) => [i.site, i.resolvedAt]).sort()).toEqual([['blog', null], ['shop', null]]);
  await rounds(2, 200);
  const { incidents } = await owner.query(api.app.overview, {});
  expect(incidents).toHaveLength(2);
  expect(incidents.every((i) => i.resolvedAt)).toBe(true);
});

test('only the owner gets in, and nobody does before an owner is set', async () => {
  const { t, owner } = await world();
  await expect(t.query(api.app.overview, {})).rejects.toThrow('cannot open');
  await expect(t.withIdentity({ subject: 'stranger' }).query(api.app.overview, {})).rejects.toThrow('cannot open');
  vi.stubEnv('OWNER_ID', '');
  await expect(owner.query(api.app.overview, {})).rejects.toThrow('cannot open');
  await expect(t.withIdentity({ subject: '' }).query(api.app.overview, {})).rejects.toThrow('cannot open');
});

test('the worker doors need the secret', async () => {
  const { door } = await world();
  for (const path of ['/worker/next', '/worker/fix', '/worker/branch']) {
    expect((await door(path, {}, '')).status).toBe(401);
    expect((await door(path, {}, 'Bearer wrong')).status).toBe(401);
  }
  vi.stubEnv('WORKER_SECRET', 'short');
  expect((await door('/worker/next', {}, 'Bearer short')).status).toBe(503);
});

test('from broken to approved branch', async () => {
  const { t, rounds, door, owner } = await world();
  await rounds(3, 500);
  const { investigate } = (await door('/worker/next', {})).body;
  expect(investigate.map((j: { site: string }) => j.site)).toEqual(['shop']);
  const incident = investigate[0].incident;
  expect((await door('/worker/fix', { incident, ...fix })).status).toBe(200);
  expect((await door('/worker/fix', { incident, ...fix })).status).toBe(200);
  expect((await door('/worker/fix', { incident, ...fix, digest: 'swapped' })).status).toBe(409);
  expect((await door('/worker/branch', { incident, branch: 'x' })).status).toBe(409);

  const say = { incident, digest: 'd1', decision: 'approved' as const };
  await expect(t.mutation(api.app.decide, say)).rejects.toThrow('cannot open');
  await expect(t.withIdentity({ subject: 'stranger' }).mutation(api.app.decide, say)).rejects.toThrow('cannot open');
  await expect(owner.mutation(api.app.decide, { ...say, digest: 'old' })).rejects.toThrow('not the version');
  await owner.mutation(api.app.decide, say);
  await expect(owner.mutation(api.app.decide, { ...say, decision: 'rejected' })).rejects.toThrow('already approved');

  expect((await door('/worker/next', {})).body).toEqual({ investigate: [], approved: [{ incident, digest: 'd1' }] });
  expect((await door('/worker/branch', { incident, branch: 'night-shift/1' })).status).toBe(200);
  expect((await door('/worker/next', {})).body.approved).toEqual([]);
});

test('bad worker messages are refused', async () => {
  const { door } = await world();
  expect((await door('/worker/fix', { incident: 'nonsense', ...fix })).status).toBe(409);
  expect((await door('/worker/fix', { incident: 'x', status: 'approved' })).status).toBe(400);
});

test('alerts go to the owner\'s phone, and dead phones are dropped', async () => {
  const { t, rounds, owner } = await world();
  const token = 'ExponentPushToken[abcdefghij12345]';
  await expect(t.withIdentity({ subject: 'stranger' }).mutation(api.app.saveDevice, { token })).rejects.toThrow('cannot open');
  await expect(owner.mutation(api.app.saveDevice, { token: 'https://evil.test' })).rejects.toThrow('strange');
  await owner.mutation(api.app.saveDevice, { token });
  await owner.mutation(api.app.saveDevice, { token });
  await rounds(3, 500);
  const sent: { to: string; title: string }[] = [];
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    const messages = JSON.parse(init.body); sent.push(...messages);
    return Response.json({ data: messages.map(() => ({ status: 'error', details: { error: 'DeviceNotRegistered' } })) });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(sent.map((m) => m.to)).toContain(token);
  expect(sent[0]!.title).toMatch(/is down/);
  expect(await t.query(internal.alerts.devices, {})).toEqual([]);
});
