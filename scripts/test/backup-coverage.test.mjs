import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { test } from 'node:test';
import * as ops from '../lib/d1-ops.mjs';
import { applyMigrations, migratedDatabase, migrationFiles } from './helpers.mjs';

const { BACKUP_TABLES, ROOT, tableSetDifferences } = ops;
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');

function tablesOf(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name);
}

function countsOf(db) {
  return Object.fromEntries(
    BACKUP_TABLES.map((t) => [t, db.prepare(`SELECT count(*) AS n FROM "${t}"`).get().n]),
  );
}

test('toda tabela das migrations está classificada no backup', () => {
  const diff = tableSetDifferences([...tablesOf(migratedDatabase()), 'd1_migrations']);
  assert.deepEqual(diff.unknown, []);
  assert.deepEqual(diff.missing, []);
});

test('toda tabela exportável pela interface também entra no backup', () => {
  const source = read('apps/api/src/modules/export/tables.ts');
  const list = /EXPORT_TABLES = Object\.freeze\(\[([\s\S]*?)\]/.exec(source)?.[1] ?? '';
  const names = [...list.matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1]);
  assert.ok(names.length > 40);
  assert.deepEqual(
    names.filter((name) => !BACKUP_TABLES.includes(name)),
    [],
  );
});

test('os dados do ensaio preenchem toda tabela do backup', () => {
  const db = new DatabaseSync(':memory:');
  const files = migrationFiles();
  applyMigrations(db, files.slice(0, 3));
  db.exec(read('scripts/fixtures/drill-data-core.sql'));
  applyMigrations(db, files.slice(3));
  for (const path of ops.DRILL_FIXTURES) db.exec(read(path));
  assert.deepEqual(ops.emptyTables(countsOf(db)), []);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('o ensaio acusa a tabela que ficou sem dados', () => {
  const counts = Object.fromEntries(BACKUP_TABLES.map((t) => [t, 1]));
  assert.deepEqual(ops.emptyTables(counts), []);
  assert.deepEqual(ops.emptyTables({ ...counts, finance_budgets: 0 }), ['finance_budgets']);
  delete counts.weekly_plans;
  assert.deepEqual(ops.emptyTables(counts), ['weekly_plans']);
});

test('só as tabelas da migration ainda não aplicada em produção constam como pendentes', () => {
  assert.deepEqual(ops.PENDING_TABLES, [
    'period_targets',
    'month_reviews',
    'habit_evidence',
    'habits',
    'habit_rules',
    'habit_logs',
    'connector_grants',
    'connector_tokens',
  ]);
});

test('restaura backup comum só completo e aceita o anterior a uma migration', () => {
  const manifest = (names, preMigration) => ({
    preMigration,
    tables: names.map((name) => ({ name, rows: 0 })),
  });
  const older = BACKUP_TABLES.filter((name) => name !== 'personal_records');
  assert.deepEqual(ops.restorableTables(manifest(BACKUP_TABLES)), [...BACKUP_TABLES]);
  assert.deepEqual(ops.restorableTables(manifest(older, true)), older);
  assert.throws(() => ops.restorableTables(manifest(older)), /allowlist/);
  assert.throws(() => ops.restorableTables(manifest([...older, 'sessions'], true)), /allowlist/);
  assert.throws(() => ops.restorableTables(manifest([...older, older[0]], true)), /allowlist/);
});
