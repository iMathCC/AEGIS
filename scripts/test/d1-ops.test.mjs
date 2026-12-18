import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BACKUP_TABLES,
  EXCLUDED_TABLES,
  MANAGED_TABLES,
  countDrift,
  fingerprint,
  migrationDifferences,
  tableSetDifferences,
} from '../lib/d1-ops.mjs';

const ALL_TABLES = [...BACKUP_TABLES, ...EXCLUDED_TABLES, ...MANAGED_TABLES];

test('tableSetDifferences cobre exatamente a união dos allowlists', () => {
  const result = tableSetDifferences(ALL_TABLES);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unknown, []);
  assert.deepEqual(result.expected, [...ALL_TABLES].sort());
  assert.deepEqual(result.actual, [...ALL_TABLES].sort());
});

test('tableSetDifferences aponta tabelas ausentes e desconhecidas', () => {
  const actual = ALL_TABLES.filter((table) => table !== 'users').concat('drill_new_table');
  const result = tableSetDifferences(actual);
  assert.deepEqual(result.missing, ['users']);
  assert.deepEqual(result.unknown, ['drill_new_table']);
});

test('tableSetDifferences aceita allowlists injetadas', () => {
  const result = tableSetDifferences(['a', 'b'], {
    backupTables: ['a'],
    excludedTables: ['b'],
    managedTables: [],
  });
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unknown, []);
});

test('countDrift retorna apenas as tabelas com contagem alterada', () => {
  const before = { users: 2, audit_log: 5 };
  const after = { users: 2, audit_log: 6 };
  assert.deepEqual(countDrift(before, after, ['users', 'audit_log']), [
    { table: 'audit_log', before: 5, after: 6 },
  ]);
  assert.deepEqual(countDrift(before, before, ['users', 'audit_log']), []);
});

test('migrationDifferences compara lista e ordem', () => {
  const target = ['0000_init', '0001_core'];
  assert.equal(migrationDifferences(target, target).matches, true);
  assert.equal(migrationDifferences([...target].reverse(), target).matches, false);

  const diff = migrationDifferences(target, ['0000_init', '0002_extra']);
  assert.equal(diff.matches, false);
  assert.deepEqual(diff.missingInTarget, ['0001_core']);
  assert.deepEqual(diff.extraInTarget, ['0002_extra']);
});

test('fingerprint é determinístico e sensível a conteúdo e ordem', () => {
  const schema = [
    ['table', 'users'],
    ['table', 'goals'],
  ];
  assert.equal(fingerprint(schema), fingerprint([...schema]));
  assert.notEqual(fingerprint(schema), fingerprint([...schema].reverse()));
  assert.notEqual(
    fingerprint(schema),
    fingerprint([
      ['table', 'users'],
      ['table', 'audit_log'],
    ]),
  );
});
