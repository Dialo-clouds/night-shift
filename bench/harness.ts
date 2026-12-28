import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { investigate, type Outcome } from '../src/agent.ts';
import type { Model } from '../src/llm.ts';
import { Workspace } from '../src/workspace.ts';
import type { CodeFault, Fault } from './faults.ts';

export type Score = { id: string; kind: Fault['kind']; solved: boolean; wrongFix: boolean; outcome: Outcome };
const shop = fileURLToPath(new URL('./shop', import.meta.url));

function brokenShop(fault: Fault): { dir: string; clean: () => void } {
  const box = mkdtempSync(join(tmpdir(), 'night-shift-shop-'));
  cpSync(shop, box, { recursive: true });
  if (fault.kind === 'code') {
    const path = join(box, fault.file);
    const body = readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
    if (body.split(fault.good).length !== 2) throw new Error(`${fault.id}: the good code must appear exactly once`);
    writeFileSync(path, body.replace(fault.good, () => fault.bad));
  }
  return { dir: box, clean: () => rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

export async function hiddenCheck(ws: Workspace, fault: CodeFault): Promise<boolean> {
  const file = 'tests/hidden.test.ts';
  writeFileSync(join(ws.root, file), `import assert from 'node:assert/strict';\n${fault.check}\n`);
  const [hidden, all] = await Promise.all([ws.test([file]), ws.test(['tests/shop.test.ts'])]);
  rmSync(join(ws.root, file));
  return hidden.passed && all.passed;
}

export async function attempt(fault: Fault, model: Model): Promise<Score> {
  const broken = brokenShop(fault);
  const ws = new Workspace(broken.dir);
  try {
    const outcome = await investigate(ws, fault.report, model);
    const solved = fault.kind === 'outside'
      ? outcome.status === 'not_code'
      : outcome.status === 'fix_ready' && await hiddenCheck(ws, fault);
    // Worse than no answer: a fix offered for approval that does not work.
    const wrongFix = outcome.status === 'fix_ready' && !solved;
    return { id: fault.id, kind: fault.kind, solved, wrongFix, outcome };
  } finally {
    ws.dispose();
    broken.clean();
  }
}
