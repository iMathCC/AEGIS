import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import {
  all,
  applyAdaptationSchema,
  executeSql,
  resetDatabase,
  run,
  type Binding,
} from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

const NOW_ISO = new Date().toISOString();
const DAY_MS = 24 * 60 * 60 * 1000;
const SOURCE_ID = 'src_manual';

function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * DAY_MS).toISOString();
}
function localDaysAgo(days: number): string {
  return isoDaysAgo(days).slice(0, 10);
}

async function sql(strings: TemplateStringsArray, ...values: Binding[]): Promise<void> {
  const statement = strings.reduce(
    (acc, part, index) => acc + part + (index < values.length ? '?' : ''),
    '',
  );
  await run(statement, ...values);
}

async function expectError(response: Response, code: string): Promise<void> {
  expect(await bodyOf(response)).toMatchObject({ error: { code } });
}

let client: Client;

async function setup(): Promise<void> {
  await resetDatabase();
  await applyAdaptationSchema();
  await executeSql(seedSql);
  client = (await performSetup()).client;
}

async function seedExecutionPressure(): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    const id = `00000000-0000-4000-8000-00000000010${i}`;
    await sql`INSERT INTO tasks (id, title, status, priority, due_date, source_id, created_at, updated_at)
      VALUES (${id}, ${`Tarefa atrasada ${i}`}, ${'todo'}, ${'high'}, ${localDaysAgo(5 + i)}, ${SOURCE_ID}, ${isoDaysAgo(10)}, ${NOW_ISO})`;
  }
  await sql`INSERT INTO tasks (id, title, status, priority, source_id, created_at, updated_at)
    VALUES (${'00000000-0000-4000-8000-000000000120'}, ${'Tarefa bloqueada'}, ${'blocked'}, ${'medium'}, ${SOURCE_ID}, ${isoDaysAgo(3)}, ${NOW_ISO})`;
  await sql`INSERT INTO capacity_profiles (id, weekly_minutes, contingency_percent, is_active, source_id, created_at, updated_at)
    VALUES (${'00000000-0000-4000-8000-000000000200'}, ${600}, ${10}, ${1}, ${SOURCE_ID}, ${NOW_ISO}, ${NOW_ISO})`;
}

async function firstProposalId(): Promise<string> {
  const response = await client.request('/adaptation/proposals');
  expect(response.status).toBe(200);
  const body = await bodyOf<{ data: Array<{ id: string }> }>(response);
  expect(body.data.length).toBeGreaterThan(0);
  return body.data[0]!.id;
}

describe('D33 - Retestes D31 (C02/C03/C05/D01/D02) e integridade', () => {
  beforeEach(async () => {
    await setup();
  }, 30_000);

  it('C02: versão stale real retorna 409 CONFLICT (não 200)', async () => {
    await seedExecutionPressure();
    const proposalId = await firstProposalId();

    const first = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'accept', version: 1 },
      headers: { 'Idempotency-Key': `d33-c02-a-${crypto.randomUUID()}` },
    });
    expect(first.status).toBe(201);

    const second = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'defer', version: 1 },
      headers: { 'Idempotency-Key': `d33-c02-b-${crypto.randomUUID()}` },
    });
    expect(second.status).toBe(200);

    // Stale: current version is now 2, sending version 1.
    const stale = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'reject', version: 1 },
      headers: { 'Idempotency-Key': `d33-c02-c-${crypto.randomUUID()}` },
    });
    expect(stale.status).toBe(409);
    await expectError(stale, 'CONFLICT');
  });

  it('C03: replay idempotente isolado retorna mesma resposta sem duplicar auditoria', async () => {
    await seedExecutionPressure();
    const proposalId = await firstProposalId();
    const headers = { 'Idempotency-Key': `d33-c03-${crypto.randomUUID()}` };
    const payload = { proposalId, action: 'defer', version: 1 };

    const first = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: payload,
      headers,
    });
    expect(first.status).toBe(201);
    const firstBody = await bodyOf(first);

    const replay = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: payload,
      headers,
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await bodyOf(replay)).toEqual(firstBody);

    const audits = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'adaptation_decision'",
    );
    expect(audits).toHaveLength(1);
  });

  it('C05: decisão concorrente com versão já consumida não duplica aplicação (proteção servidor)', async () => {
    await seedExecutionPressure();
    const proposalId = await firstProposalId();

    const [r1, r2] = await Promise.all([
      client.request('/adaptation/decisions', {
        method: 'POST',
        json: { proposalId, action: 'accept', version: 1 },
        headers: { 'Idempotency-Key': `d33-c05-1-${crypto.randomUUID()}` },
      }),
      client.request('/adaptation/decisions', {
        method: 'POST',
        json: { proposalId, action: 'accept', version: 1 },
        headers: { 'Idempotency-Key': `d33-c05-2-${crypto.randomUUID()}` },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    // Uma deve suceder, a outra deve falhar por conflito/versão - nunca duas aplicações.
    expect(statuses[0]).toBe(201);
    expect([409, 400]).toContain(statuses[1]);

    const decisions = await all<{ id: string }>(
      'SELECT id FROM adaptation_decisions WHERE proposal_id = ?',
      proposalId,
    );
    expect(decisions.length).toBe(1);
  });

  it('D01: body inválido/shape inválido retorna 400 VALIDATION_ERROR', async () => {
    await seedExecutionPressure();
    const proposalId = await firstProposalId();
    const headers = { 'Idempotency-Key': `d33-d01-${crypto.randomUUID()}` };

    const missing = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { action: 'accept', version: 1 },
      headers,
    });
    expect(missing.status).toBe(400);
    await expectError(missing, 'VALIDATION_ERROR');

    const wrongType = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'accept', version: '1' },
      headers: { 'Idempotency-Key': `d33-d01-b-${crypto.randomUUID()}` },
    });
    expect(wrongType.status).toBe(400);
    await expectError(wrongType, 'VALIDATION_ERROR');

    const badEnum = await client.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'approve', version: 1 },
      headers: { 'Idempotency-Key': `d33-d01-c-${crypto.randomUUID()}` },
    });
    expect(badEnum.status).toBe(400);
    await expectError(badEnum, 'VALIDATION_ERROR');
  });

  it('D02: requisição sem credenciais retorna 401 UNAUTHENTICATED', async () => {
    await seedExecutionPressure();
    const proposalId = await firstProposalId();
    const anon = await newClient();
    const response = await anon.request('/adaptation/decisions', {
      method: 'POST',
      json: { proposalId, action: 'accept', version: 1 },
      headers: { 'Idempotency-Key': `d33-d02-${crypto.randomUUID()}` },
    });
    expect(response.status).toBe(401);
    await expectError(response, 'UNAUTHENTICATED');
  });
});
