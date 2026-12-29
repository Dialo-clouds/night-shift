import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { groq } from '../src/llm.ts';
import { faults } from './faults.ts';
import { attempt, type Score } from './harness.ts';

const key = process.env.GROQ_API_KEY;
const name = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
if (!key) { console.error('Put GROQ_API_KEY in the .env file first.'); process.exit(1); }

// "--resume <file name>" carries on a stopped exam. Problems already marked keep their first mark.
const args = process.argv.slice(2);
const resume = args[0] === '--resume' ? args[1] : undefined;
const only = resume ? [] : args;
const ask = groq(key, name, 1800);
const list = faults.filter((f) => !only.length || only.includes(f.id));
const folder = new URL('./results/', import.meta.url);
const before = resume ? JSON.parse(readFileSync(new URL(resume, folder), 'utf8')) as { at: string; model: string; planned: number; scores: Score[]; resumed?: string[] } : null;
if (before && (before.model !== name || before.planned !== list.length)) { console.error('That exam used a different model or list of problems.'); process.exit(1); }
const scores: Score[] = before?.scores ?? [];
const at = before?.at ?? new Date().toISOString();
const resumed = before ? [...(before.resumed ?? []), new Date().toISOString()] : undefined;
const file = new URL(`${at.replaceAll(':', '-')}.json`, folder);
mkdirSync(folder, { recursive: true });
// One at a time, to stay inside the free plan's limits.
for (const fault of list) {
  if (scores.some((s) => s.id === fault.id)) continue;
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
  writeFileSync(file, JSON.stringify({ at, resumed, model: name, planned: list.length, tried: scores.length, ...totals(), scores }, null, 1));
}
