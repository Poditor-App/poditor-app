/**
 * A small stand-in for Cloudflare D1 on top of Node's built-in SQLite, so the
 * Worker's data API can be tested without Cloudflare. Applies the real
 * migrations from worker/migrations.
 */
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url));

class Statement {
  constructor(db, sql, args = []) {
    this.db = db;
    this.sql = sql;
    this.args = args;
  }
  bind(...args) {
    return new Statement(this.db, this.sql, args);
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.args) ?? null;
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.args) };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.args);
    return { meta: { changes: Number(r.changes) } };
  }
}

export function createD1({ upTo } = {}) {
  const db = new DatabaseSync(':memory:');
  const d1 = {
    sqlite: db,
    prepare: (sql) => new Statement(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    applied: new Set(),
    /** Applies migrations not applied yet, up to and including `limit` when given. */
    migrate(limit) {
      for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
        if (limit && f > limit) break;
        if (d1.applied.has(f)) continue;
        db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'));
        d1.applied.add(f);
      }
    },
  };
  d1.migrate(upTo);
  return d1;
}
