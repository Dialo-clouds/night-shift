import assert from 'node:assert/strict';
import test from 'node:test';
import { groq } from '../src/llm.ts';

const answer = () => new Response(JSON.stringify({ choices: [{ message: { content: 'hi' } }], usage: { total_tokens: 3 } }));
const instant = (t: test.TestContext) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (f: () => void, ms: number) => { now += ms; setImmediate(f); });
};

test('a dropped connection is waited out', async (t) => {
  instant(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { if (++calls < 4) throw new TypeError('fetch failed'); return answer(); });
  assert.equal((await groq('k', 'm', 1800)([], [])).message.content, 'hi');
  assert.equal(calls, 4);
});

test('it gives up when the connection stays down', async (t) => {
  instant(t);
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('fetch failed'); });
  await assert.rejects(groq('k', 'm')([], []), /Could not reach the AI service: fetch failed/);
});
