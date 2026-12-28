import { DatabaseSync } from 'node:sqlite';
import type { Result } from './check.ts';
import type { Outcome } from './agent.ts';
import { digest } from './approve.ts';
import { START, step, type Change, type Track } from './incidents.ts';

export type Incident = { id: number; site: string; reason: string; page: string; openedAt: number; resolvedAt: number | null };

export type Decision = 'approved' | 'rejected';
export type Fix = Outcome & { incident: number; at: number; digest: string; decision: Decision | null; branch: string | null };

export class Store {
  db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS checks (site TEXT, at INTEGER, ms INTEGER, state TEXT, reason TEXT);
      CREATE INDEX IF NOT EXISTS checks_site ON checks (site, at);
      CREATE TABLE IF NOT EXISTS tracks (site TEXT PRIMARY KEY, fails INTEGER, passes INTEGER, open INTEGER);
      CREATE TABLE IF NOT EXISTS incidents (
        id INTEGER PRIMARY KEY, site TEXT NOT NULL, reason TEXT NOT NULL, page TEXT NOT NULL, openedAt INTEGER NOT NULL, resolvedAt INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS one_open ON incidents (site) WHERE resolvedAt IS NULL;
      CREATE TABLE IF NOT EXISTS fixes (
        incident INTEGER PRIMARY KEY REFERENCES incidents (id), at INTEGER NOT NULL, outcome TEXT NOT NULL,
        digest TEXT NOT NULL, decision TEXT, branch TEXT);
    `);
  }

  record(r: Result): Change {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT INTO checks VALUES (?, ?, ?, ?, ?)').run(r.site, r.at, r.ms, r.state, r.reason);
      const row = this.db.prepare('SELECT fails, passes, open FROM tracks WHERE site = ?').get(r.site) as
        { fails: number; passes: number; open: number } | undefined;
      const before: Track = row ? { ...row, open: row.open === 1 } : START;
      const { track, change } = step(before, r.state);
      this.db.prepare('INSERT OR REPLACE INTO tracks VALUES (?, ?, ?, ?)').run(r.site, track.fails, track.passes, track.open ? 1 : 0);
      if (change === 'opened') this.db.prepare('INSERT INTO incidents (site, reason, page, openedAt) VALUES (?, ?, ?, ?)').run(r.site, r.reason, r.page ?? '', r.at);
      if (change === 'resolved') this.db.prepare('UPDATE incidents SET resolvedAt = ? WHERE site = ? AND resolvedAt IS NULL').run(r.at, r.site);
      this.db.exec('COMMIT');
      return change;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  incidents(): Incident[] {
    return this.db.prepare('SELECT * FROM incidents ORDER BY id DESC').all() as unknown as Incident[];
  }

  recent(site: string, limit: number): Pick<Result, 'at' | 'ms' | 'state' | 'reason'>[] {
    const rows = this.db.prepare('SELECT at, ms, state, reason FROM checks WHERE site = ? ORDER BY at DESC LIMIT ?').all(site, limit);
    return rows.reverse() as unknown as Pick<Result, 'at' | 'ms' | 'state' | 'reason'>[];
  }

  saveFix(incident: number, outcome: Outcome, at: number) {
    this.db.prepare('INSERT INTO fixes (incident, at, outcome, digest) VALUES (?, ?, ?, ?)').run(incident, at, JSON.stringify(outcome), digest(outcome.files));
  }

  fix(incident: number): Fix | null {
    const row = this.db.prepare('SELECT * FROM fixes WHERE incident = ?').get(incident) as
      { incident: number; at: number; outcome: string; digest: string; decision: Decision | null; branch: string | null } | undefined;
    if (!row) return null;
    const { outcome, ...rest } = row;
    return { ...(JSON.parse(outcome) as Outcome), ...rest };
  }

  decide(incident: number, decision: Decision, branch: string | null) {
    this.db.prepare('UPDATE fixes SET decision = ?, branch = ? WHERE incident = ? AND decision IS NULL').run(decision, branch, incident);
  }

  close() { this.db.close(); }
}
