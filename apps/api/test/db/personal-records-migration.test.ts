import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyFinanceBudgetsSchema,
  applyPersonalRecordsMigration,
  first,
  indexNames,
  resetDatabase,
  run,
  tableNames,
} from './helpers';

describe('migração 0017 — registros pessoais', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('é aditiva sobre o schema da 0016 e instala o índice único', async () => {
    await applyFinanceBudgetsSchema();
    const before = await tableNames();
    expect(before).not.toContain('personal_records');
    await applyPersonalRecordsMigration();
    expect(await tableNames()).toContain('personal_records');
    expect(await indexNames('personal_records')).toContain('uq_personal_records_kind_ref');
    await run(
      `INSERT INTO personal_records (id, kind, ref_id, data) VALUES ('a','opportunity','k','{}')`,
    );
    await expect(
      run(
        `INSERT INTO personal_records (id, kind, ref_id, data) VALUES ('b','opportunity','k','{}')`,
      ),
    ).rejects.toThrow(/UNIQUE/);
    const row = await first<{ status: string; version: number }>(
      `SELECT status, version FROM personal_records`,
    );
    expect(row).toEqual({ status: 'active', version: 1 });
  });
});
