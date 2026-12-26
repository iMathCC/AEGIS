import { beforeEach, describe, expect, it } from 'vitest';
import {
  all,
  applyCurrentSchema,
  applyPersonalRecordsSchema,
  applySessionBrowserMigration,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

const columns = async () =>
  (await all<{ name: string; type: string; notnull: number }>(`PRAGMA table_info(sessions)`)).map(
    ({ name, type, notnull }) => ({ name, type: type.toUpperCase(), notnull }),
  );
const schemaObjects = () =>
  all(
    `SELECT type, name FROM sqlite_master WHERE tbl_name = 'sessions' AND type <> 'table' ORDER BY name`,
  );
const NEW_COLUMN = { name: 'user_agent_summary', type: 'TEXT', notnull: 0 };

describe('migração 0018 — resumo do navegador na sessão', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('em banco vazio, o schema atual tem a coluna opcional', async () => {
    await applyCurrentSchema();
    expect(await columns()).toContainEqual(NEW_COLUMN);
  });

  it('em upgrade, só acrescenta a coluna e preserva sessões, índices e gatilhos', async () => {
    await applyPersonalRecordsSchema();
    await run(`INSERT INTO users (id, display_name) VALUES ('u1','Sintético')`);
    for (const id of ['1', '2']) {
      await run(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, user_agent_hash)
         VALUES ('s${id}','u1','${id.repeat(64)}','2099-01-01T00:00:00.000Z','${'c'.repeat(64)}')`,
      );
    }
    const before = {
      columns: await columns(),
      objects: await schemaObjects(),
      tables: await tableNames(),
      rows: await all<Record<string, unknown>>('SELECT * FROM sessions ORDER BY id'),
    };

    await applySessionBrowserMigration();

    expect(await columns()).toEqual([...before.columns, NEW_COLUMN]);
    expect(await schemaObjects()).toEqual(before.objects);
    expect(before.objects).toContainEqual({ type: 'trigger', name: 'sessions_active_limit' });
    expect(await tableNames()).toEqual(before.tables);
    expect(await all('SELECT * FROM sessions ORDER BY id')).toEqual(
      before.rows.map((row) => ({ ...row, user_agent_summary: null })),
    );
    expect(await all('PRAGMA foreign_key_check')).toEqual([]);

    // O código anterior à 0018 não conhece a coluna e continua gravando: é o que permite o rollback.
    await run(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES ('s3','u1','${'3'.repeat(64)}','2099-01-01T00:00:00.000Z')`,
    );
  });
});
