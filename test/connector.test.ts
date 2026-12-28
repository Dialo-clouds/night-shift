import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Engine } from '../src/engine.ts';
import { dashboard } from '../src/server.ts';
import { Store } from '../src/store.ts';

// Starts the connector as its own program and talks to it the way an AI app does.
async function connect(t: TestContext, port: number) {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [fileURLToPath(new URL('../src/connector.ts', import.meta.url))], env: { NIGHT_SHIFT_PORT: String(port) },
  }));
  t.after(() => client.close());
  return {
    client,
    ask: async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { failed: r.isError === true, text: (r.content as { text: string }[])[0]!.text };
    },
  };
}

async function engine(t: TestContext) {
  const store = new Store(':memory:');
  const e = new Engine([{ id: 'shop', url: 'https://shop.test/', contains: '', repo: '.' }, { id: 'blog', url: 'https://blog.test/', contains: '' }], store, null);
  for (const at of [1, 2, 3]) {
    store.record({ site: 'shop', at, ms: 5, state: 'down', reason: 'Answered with status 500', page: 'PRIVATE PAGE TEXT' });
    store.record({ site: 'blog', at, ms: 5, state: 'up', reason: '' });
  }
  const files = [{ path: 'src/a.ts', before: 'a', after: 'b' }];
  store.saveFix(1, { status: 'fix_ready', cause: 'A typing mistake.', diff: '-a\n+b', files, steps: 1, tokens: 1 }, 4);
  const server = dashboard(e).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); store.close(); });
  return { store, port: (server.address() as AddressInfo).port };
}

test('an AI app can ask about sites, incidents and fixes', async (t) => {
  const { port } = await engine(t);
  const { client, ask } = await connect(t, port);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((x) => x.name).sort(), ['get_fix', 'get_site_status', 'list_incidents']);
  assert.ok(tools.every((x) => x.annotations?.readOnlyHint));

  const status = (await ask('get_site_status')).text;
  assert.match(status, /shop .*DOWN\. Answered with status 500/);
  assert.match(status, /blog .*UP/);
  assert.match(status, /approval: incident 1/);
  assert.match((await ask('list_incidents', { open_only: true })).text, /Still broken.*a fix is ready/);
  const fix = await ask('get_fix', { incident_id: 1 });
  assert.match(fix.text, /A typing mistake[\s\S]*-a\n\+b[\s\S]*Only the owner/);
  assert.ok(!/PRIVATE/.test(status + fix.text));
});

test('asking through the connector never changes anything', async (t) => {
  const { port, store } = await engine(t);
  const { ask } = await connect(t, port);
  await ask('get_fix', { incident_id: 1 });
  const extra = await ask('get_fix', { incident_id: 1, decision: 'approved' }).catch(() => null);
  if (extra) assert.match(extra.text, /Decision: waiting/);
  assert.equal(store.fix(1)!.decision, null);
});

test('it admits when it does not know', async (t) => {
  const { port } = await engine(t);
  const live = await connect(t, port);
  assert.deepEqual(await live.ask('get_fix', { incident_id: 99 }), { failed: true, text: 'There is no recent incident 99' });
  const spare = createServer().listen(0, '127.0.0.1'); await once(spare, 'listening');
  const free = (spare.address() as AddressInfo).port; spare.close(); await once(spare, 'close');
  const off = await (await connect(t, free)).ask('get_site_status');
  assert.ok(off.failed);
  assert.match(off.text, /not running/);
});
