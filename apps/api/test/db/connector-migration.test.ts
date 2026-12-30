import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyCurrentSchema,
  applyMigration,
  applyProgressSchema,
  executeSql,
  first,
  indexNames,
  resetDatabase,
  run,
} from './helpers';
import connectorMigration from '../../migrations/0021_conector.sql?raw';

const HASH = 'a'.repeat(64);
const token = (hash: string, kind: string, challenge: string, grant = 'g1') =>
  run(`INSERT INTO connector_tokens (token_hash, grant_id, kind, code_challenge, redirect_uri, expires_at)
    VALUES ('${hash}','${grant}','${kind}',${challenge},${challenge},'2027-01-01T00:00:00.000Z')`);

describe('migração 0021 — conector', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('instala tabelas, índices e restrições', async () => {
    await applyCurrentSchema();
    await executeSql(seedSql);
    await run(`INSERT INTO users (id, display_name, timezone) VALUES ('u1','Teste','UTC')`);
    await run(
      `INSERT INTO connector_grants (id, user_id, client_name, scope) VALUES ('g1','u1','Claude','aegis:read')`,
    );
    expect(await indexNames('connector_grants')).toContain('idx_connector_grants_user');
    expect(await indexNames('connector_tokens')).toEqual(
      expect.arrayContaining(['idx_connector_tokens_grant', 'idx_connector_tokens_expires']),
    );
    await token(HASH, 'access', 'NULL');
    await expect(token(HASH, 'access', 'NULL')).rejects.toThrow(/UNIQUE/);
    await expect(token('curto', 'access', 'NULL')).rejects.toThrow(/CHECK/);
    await expect(token('b'.repeat(64), 'outro', 'NULL')).rejects.toThrow(/CHECK/);
    await expect(token('b'.repeat(64), 'code', 'NULL')).rejects.toThrow(/CHECK/);
    await expect(token('b'.repeat(64), 'access', 'NULL', 'x')).rejects.toThrow(/FOREIGN KEY/);
  });

  it('upgrade a partir da 0020 preserva dados existentes', async () => {
    await applyProgressSchema();
    await executeSql(seedSql);
    await run(
      `INSERT INTO habits (id, name, position, start_date) VALUES ('h1','A',1,'2027-01-01')`,
    );
    await applyMigration(connectorMigration);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM habits')).n).toBe(1);
  });
});
