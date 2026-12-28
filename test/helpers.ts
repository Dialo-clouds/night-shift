import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Model } from '../src/llm.ts';

export function project(t: TestContext, files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'night-shift-test-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return dir;
}

// Plays back fixed tool calls, so the tests never need the real AI.
export function scripted(...calls: [string, Record<string, string>][]): Model & { answers: string[] } {
  let i = 0;
  const answers: string[] = [];
  const model: Model = async (messages) => {
    const last = messages.at(-1)!;
    if (last.role === 'tool') answers.push(last.content);
    const [name, args] = calls[i] ?? ['give_up', { cause: 'script ended' }];
    return { message: { role: 'assistant', content: null, tool_calls: [{ id: `c${i++}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, tokens: 10 };
  };
  return Object.assign(model, { answers });
}
