import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyConnectorSchema,
  applyPagesBeforeMigration,
  executeSql,
  first,
  resetDatabase,
  run,
} from './helpers';

const BOOK = `INSERT INTO reading_materials (id, title, reading_status, total_pages, origin_kind, source_id) VALUES ('m1','Livro','reading',200,'observed','src_manual')`;
const SESSION = `INSERT INTO reading_sessions (id, material_id, date, pages_read, origin_kind, source_id) VALUES ('s1','m1','2026-12-01',30,'observed','src_manual')`;

describe('migração 0022 — páginas lidas antes', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('upgrade a partir da 0021 preserva livros e sessões, com a coluna nova em 0', async () => {
    await applyConnectorSchema();
    await executeSql(seedSql);
    await run(BOOK);
    await run(SESSION);
    await applyPagesBeforeMigration();
    expect(
      await first('SELECT title, reading_status, total_pages, pages_before FROM reading_materials'),
    ).toEqual({ title: 'Livro', reading_status: 'reading', total_pages: 200, pages_before: 0 });
    expect(await first('SELECT material_id, pages_read FROM reading_sessions')).toEqual({
      material_id: 'm1',
      pages_read: 30,
    });
    expect(
      await first<{ n: number }>('SELECT count(*) AS n FROM pragma_foreign_key_check()'),
    ).toEqual({ n: 0 });
  });

  it('a coluna é obrigatória e tem padrão 0', async () => {
    await applyConnectorSchema();
    await executeSql(seedSql);
    await applyPagesBeforeMigration();
    await run(BOOK);
    await expect(
      run("UPDATE reading_materials SET pages_before = NULL WHERE id = 'm1'"),
    ).rejects.toThrow(/NOT NULL/);
  });
});
