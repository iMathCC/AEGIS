import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { EXPECTED_TRIGGERS, ROOT } from '../lib/d1-ops.mjs';
import * as localDb from '../lib/local-db.mjs';
import { migratedDatabase } from './helpers.mjs';

const seedSql = readFileSync(resolve(ROOT, 'packages/db/src/seed.sql'), 'utf8');

function triggerNames(db) {
  return db
    .prepare("SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name")
    .all()
    .map((row) => row.name);
}

test('as migrations criam exatamente os gatilhos esperados', () => {
  assert.deepEqual(triggerNames(migratedDatabase()), [...EXPECTED_TRIGGERS].sort());
});

test('limpar o banco do E2E mantém todos os gatilhos, e eles continuam ativos', () => {
  const db = migratedDatabase();
  db.exec(seedSql);
  const audit =
    "INSERT INTO audit_log (entity_type, entity_id, action, actor_type) VALUES ('task', 'x', 'create', 'user')";
  db.exec(audit);
  localDb.wipeAndSeed(db, seedSql);
  assert.deepEqual(triggerNames(db), [...EXPECTED_TRIGGERS].sort());
  assert.equal(db.prepare('SELECT count(*) AS n FROM audit_log').get().n, 0);
  db.exec(audit);
  assert.throws(() => db.exec('DELETE FROM audit_log'));
});

test('a preparação falha se faltar algum gatilho', () => {
  const db = migratedDatabase();
  db.exec('DROP TRIGGER audit_log_no_delete');
  assert.throws(() => localDb.wipeAndSeed(db, seedSql), /audit_log_no_delete/);
  assert.throws(() => localDb.assertTriggers(db), /audit_log_no_delete/);
  assert.throws(() => localDb.assertTriggers(new DatabaseSync(':memory:')), /gatilhos ausentes/i);
});
