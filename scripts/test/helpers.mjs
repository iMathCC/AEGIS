import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { ROOT } from '../lib/d1-ops.mjs';

const MIGRATIONS_DIR = resolve(ROOT, 'apps/api/migrations');

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

/** Cada migration numa transação, como o Wrangler faz (algumas dependem de `defer_foreign_keys`). */
export function applyMigrations(db, files = migrationFiles()) {
  for (const name of files) {
    db.exec('BEGIN');
    db.exec(readFileSync(resolve(MIGRATIONS_DIR, name), 'utf8'));
    db.exec('COMMIT');
  }
}

export function migratedDatabase() {
  const db = new DatabaseSync(':memory:');
  applyMigrations(db);
  return db;
}
