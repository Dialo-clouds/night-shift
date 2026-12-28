import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Site } from './check.ts';
import { dashboard } from './server.ts';
import { Engine } from './engine.ts';
import { groq } from './llm.ts';
import { Store } from './store.ts';

export const DATA = fileURLToPath(new URL('../data/', import.meta.url));

export function run(sites: Site[], db: string, port: number, every: number) {
  mkdirSync(DATA, { recursive: true });
  const key = process.env.GROQ_API_KEY;
  const engine = new Engine(sites, new Store(`${DATA}${db}`), key ? groq(key, process.env.GROQ_MODEL || 'openai/gpt-oss-120b') : null);
  let retryAt = 0;
  const loop = async () => {
    await engine.round().catch((e) => console.error('round failed', e));
    // Not awaited: a long repair must not stop the other sites being watched.
    if (Date.now() >= retryAt) engine.repair().catch((e) => {
      console.error('repair failed, trying again in 10 minutes:', e instanceof Error ? e.message : e);
      retryAt = Date.now() + 600_000;
    });
    setTimeout(loop, every);
  };
  void loop();
  dashboard(engine).listen(port, '127.0.0.1', () => console.log(`Night Shift is on: http://127.0.0.1:${port}`));
}
