import { readFileSync } from 'node:fs';
import type { Site } from './check.ts';
import { run } from './run.ts';

run(JSON.parse(readFileSync(new URL('../sites.json', import.meta.url), 'utf8')) as Site[], 'night-shift.db', 4600, 60_000);
