import { sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '@personal-os/db';
import {
  all,
  applyCoreSchema,
  applyIdempotencyGuardMigration,
  executeSql,
  resetDatabase,
  testDb,
} from '../db/helpers';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { executeIdempotent, type MutationPlan } from '../../src/modules/operations/idempotency';

const NOW = '2026-12-22T12:00:00.000Z';
const BODY = JSON.stringify({ data: { ok: true }, meta: {} });

function request(overrides: Partial<Parameters<typeof executeIdempotent>[0]> = {}) {
  return {
    db: createDb(testDb()),
    subject: 'user-1',
    method: 'POST',
    path: '/api/v1/scratch',
    query: '',
    clientKey: 'chave-1',
    rawBody: '{"a":1}',
    now: NOW,
    ...overrides,
  };
}

const insertRow = (id: string) => sql`INSERT INTO scratch_rows (id) VALUES (${id})`;
const plan = (...statements: ReturnType<typeof insertRow>[]): MutationPlan => ({
  status: 201,
  bodyJson: BODY,
  statements,
});
const count = async () =>
  (await all<{ n: number }>('SELECT count(*) AS n FROM scratch_rows'))[0]!.n;

beforeEach(async () => {
  await resetDatabase();
  await applyCoreSchema();
  await executeSql(seedSql);
  await applyIdempotencyGuardMigration();
  await executeSql('CREATE TABLE scratch_rows (id TEXT PRIMARY KEY)');
});

describe('idempotência: exatamente uma vez por chave', () => {
  it('a mesma chave e o mesmo corpo devolvem o resultado original sem repetir a mutação', async () => {
    let executions = 0;
    const run = () =>
      executeIdempotent(request(), () => {
        executions += 1;
        return plan(insertRow('a'));
      });
    const first = await run();
    const second = await run();
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.bodyJson).toBe(first.bodyJson);
    expect(second.opId).toBe(first.opId);
    expect(executions).toBe(1);
    expect(await count()).toBe(1);
  });

  it('a mesma chave com corpo diferente é conflito e não grava', async () => {
    await executeIdempotent(request(), () => plan(insertRow('a')));
    await expect(
      executeIdempotent(request({ rawBody: '{"a":2}' }), () => plan(insertRow('b'))),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await count()).toBe(1);
  });

  it('a chave não vale entre usuários, métodos ou caminhos', async () => {
    await executeIdempotent(request(), () => plan(insertRow('a')));
    const other = await executeIdempotent(request({ subject: 'user-2' }), () =>
      plan(insertRow('b')),
    );
    const otherPath = await executeIdempotent(request({ path: '/api/v1/outro' }), () =>
      plan(insertRow('c')),
    );
    expect(other.replayed).toBe(false);
    expect(otherPath.replayed).toBe(false);
    expect(await count()).toBe(3);
  });

  it('chave ausente, vazia, com controle ou com espaços nas pontas é recusada antes de gravar', async () => {
    for (const clientKey of [null, '', ' x', 'x ', 'a\u0000b']) {
      await expect(
        executeIdempotent(request({ clientKey: clientKey as never }), () => plan(insertRow('z'))),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    await expect(
      executeIdempotent(request({ path: 'sem-barra' }), () => plan(insertRow('z'))),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await count()).toBe(0);
  });

  it('validação de negócio roda só quando não é replay', async () => {
    let validations = 0;
    const input = request({
      validate: () => {
        validations += 1;
      },
    });
    await executeIdempotent(input, () => plan(insertRow('a')));
    await executeIdempotent(input, () => plan(insertRow('a')));
    expect(validations).toBe(1);
  });

  it('colisão de unicidade vira conflito e nada do lote é confirmado', async () => {
    await expect(
      executeIdempotent(request(), () => plan(insertRow('dup'), insertRow('dup'))),
    ).rejects.toMatchObject({ code: 'CONFLICT', message: 'Recurso já existe.' });
    expect(await count()).toBe(0);
    // a reserva não ficou órfã: a mesma chave pode ser repetida com um plano válido
    const retry = await executeIdempotent(request(), () => plan(insertRow('ok')));
    expect(retry.replayed).toBe(false);
    expect(await count()).toBe(1);
  });

  it('guard de linha alterada (versão divergente) vira conflito e desfaz o lote', async () => {
    await expect(
      executeIdempotent(request(), () => ({
        status: 200,
        bodyJson: BODY,
        statements: [
          insertRow('a'),
          sql`UPDATE scratch_rows SET id = 'x' WHERE id = 'inexistente'`,
        ],
        assertChangedAt: [1],
      })),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await count()).toBe(0);
  });

  it('falha inesperada propaga como erro e não deixa reserva presa', async () => {
    await expect(
      executeIdempotent(request(), () =>
        plan(sql`INSERT INTO tabela_que_nao_existe (id) VALUES ('a')` as never),
      ),
    ).rejects.toThrow();
    const retry = await executeIdempotent(request(), () => plan(insertRow('ok')));
    expect(retry.replayed).toBe(false);
  });
});
