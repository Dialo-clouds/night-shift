import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { faults } from '../bench/faults.ts';
import { attempt } from '../bench/harness.ts';
import { scripted } from './helpers.ts';

for (const fault of faults) {
  if (fault.kind === 'outside') {
    test(`${fault.id}: only "not our code" scores`, async () => {
      assert.ok((await attempt(fault, scripted(['not_code', { cause: 'x' }]))).solved);
      assert.ok(!(await attempt(fault, scripted(['give_up', { cause: 'x' }]))).solved);
    });
    continue;
  }
  test(`${fault.id}: the fault is real, hidden from the shop's tests, and fixable`, async () => {
    // A harmless comment is accepted by the shop's own tests, so only the hidden check can tell.
    const first = readFileSync(new URL(`../bench/shop/${fault.file}`, import.meta.url), 'utf8').match(/export function \w+/)![0];
    const comment = () => scripted(['replace', { path: fault.file, find: first, put: `// looked at\n${first}` }], ['finish', { cause: 'x' }]);
    const [broken, healthy] = await Promise.all([attempt(fault, comment()), attempt({ ...fault, bad: fault.good }, comment())]);
    assert.deepEqual([broken.outcome.status, broken.solved, broken.wrongFix], ['fix_ready', false, true]);
    assert.deepEqual([healthy.solved, healthy.wrongFix], [true, false]);
  });
}
