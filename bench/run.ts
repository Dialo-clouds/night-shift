import { mkdirSync, writeFileSync } from 'node:fs';
import { groq } from '../src/llm.ts';
import { faults } from './faults.ts';
import { attempt, type Score } from './harness.ts';

const key = process.env.GROQ_API_KEY;
const name = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
if (!key) { console.error('Put GROQ_API_KEY in the .env file first.'); process.exit(1); }

const only = process.argv.slice(2);
const ask = groq(key, name, 1800);
const list = faults.filter((f) => !only.length || only.includes(f.id));
const scores: Score[] = [];
const at = new Date().toISOString();
const file = new URL(`./results/${at.replaceAll(':', '-')}.json`, import.meta.url);
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
// One at a time, to stay inside the free plan's limits.
for (const fault of list) {
  try {
    const score = await attempt(fault, ask);
    scores.push(score);
    save();
    console.log(`${score.solved ? 'SOLVED' : score.wrongFix ? 'WRONG ' : 'MISSED'} ${fault.id} (${score.outcome.steps} steps, ${score.outcome.tokens} tokens) ${score.outcome.cause}`);
  } catch (error) {
    console.error(`STOPPED at ${fault.id}: ${error instanceof Error ? error.message : error}`);
    break;
  }
}
const { solved, wrong } = totals();
console.log(`\n${solved} of ${scores.length} solved, ${wrong} wrong fixes. Tried ${scores.length} of ${list.length}.`);
if (scores.length < list.length) process.exitCode = 1;

function totals() {
  return { solved: scores.filter((s) => s.solved).length, wrong: scores.filter((s) => s.wrongFix).length };
}

// Saved after every problem, so a limit or a lost connection never wastes the run.
function save() {
  writeFileSync(file, JSON.stringify({ at, model: name, planned: list.length, tried: scores.length, ...totals(), scores }, null, 1));
}
