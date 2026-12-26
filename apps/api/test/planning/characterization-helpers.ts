import { createDb } from '@personal-os/db';
import { expect } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import type { PlanningContext } from '../../src/modules/planning/service';
import { bodyOf, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, resetDatabase, run, testDb } from '../db/helpers';

/**
 * Apoio aos testes de caracterização de Planning: eles fixam o comportamento
 * ATUAL (inclusive bugs conhecidos, sempre comentados) para que a divisão de
 * `planning/service.ts` possa provar que nada mudou.
 */

export const CAREER_AREA = '01a1fb52-074d-7043-a390-7ce33d475268';
export const STUDIES_AREA = '01a1fb52-074d-7043-a390-78a0731bdb52';
export const LIFE_AREA = '01a1fb52-0750-73ea-8d9f-1b7d1a616075';
export const GOAL_A = '0194a4d0-0000-7000-8000-000000000081';
export const GOAL_B = '0194a4d0-0000-7000-8000-000000000082';
export const PROJECT = '0194a4d0-0000-7000-8000-000000000083';

/** 09/12/2026 23h30 em São Paulo, mas já dia 10 em UTC: pega erro de fuso. */
export const FIXED_NOW = '2026-12-10T02:30:00.000Z';
export const FIXED_TODAY = '2026-12-09';
export const FIXED_WEEK = '2026-12-07';

export interface Harness {
  client: Client;
  userId: string;
}

export async function setupPlanning(): Promise<Harness> {
  await resetDatabase();
  await applyCurrentSchema();
  await executeSql(seedSql);
  const { client, userId } = await performSetup();
  await insertGoal(GOAL_A, CAREER_AREA, 'Meta A', 3, 20);
  await insertGoal(GOAL_B, STUDIES_AREA, 'Meta B', 4, null);
  await insertProject(PROJECT, 'Projeto prioritário', 'critical');
  return { client, userId };
}

export async function insertGoal(
  id: string,
  areaId: string,
  title: string,
  priority: number,
  progress: number | null,
): Promise<void> {
  await run(
    `INSERT INTO goals (id, area_id, title, horizon, status, priority, manual_progress, target_date, source_id)
     VALUES (?, ?, ?, 'medium', 'active', ?, ?, '2026-12-31', 'src_manual')`,
    id,
    areaId,
    title,
    priority,
    progress,
  );
}

export async function insertProject(id: string, title: string, priority: string): Promise<void> {
  await run(
    `INSERT INTO projects (id, title, status, priority, source_id) VALUES (?, ?, 'active', ?, 'src_manual')`,
    id,
    title,
    priority,
  );
}

export async function insertTask(
  id: string,
  options: { goalId?: string; projectId?: string; status?: string; minutes?: number | null },
): Promise<void> {
  await run(
    `INSERT INTO tasks (id, title, goal_id, project_id, status, estimate_minutes, completed_at, source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'src_manual')`,
    id,
    `Tarefa ${id}`,
    options.goalId ?? null,
    options.projectId ?? null,
    options.status ?? 'todo',
    options.minutes ?? null,
    options.status === 'completed' ? '2026-12-01T12:00:00.000Z' : null,
  );
}

/** Contexto com relógio fixo, para o que depende de "hoje". */
export function fixedContext(userId: string): PlanningContext {
  return {
    db: createDb(testDb()),
    requestId: 'req-caracterizacao',
    subject: userId,
    ipHash: null,
    now: FIXED_NOW,
    timezone: 'America/Sao_Paulo',
  };
}

let keySequence = 0;

export async function mutate(
  client: Client,
  method: 'POST' | 'PATCH',
  path: string,
  json: unknown,
  options: { version?: number; key?: string } = {},
): Promise<Response> {
  keySequence += 1;
  const headers: Record<string, string> = {
    'Idempotency-Key': options.key ?? `caracterizacao-${keySequence}`,
  };
  if (options.version !== undefined) headers['If-Match'] = String(options.version);
  return client.request(`/planning${path}`, { method, json, headers });
}

export async function success<T>(response: Response, status: number): Promise<T> {
  const body = await bodyOf<{ data: T; meta: { requestId: string } }>(response);
  expect(response.status, JSON.stringify(body)).toBe(status);
  expect(Object.keys(body).sort()).toEqual(['data', 'meta']);
  return body.data;
}

export async function get<T>(client: Client, path: string): Promise<T> {
  return success<T>(await client.request(`/planning${path}`), 200);
}

export async function expectError(
  response: Response,
  status: number,
  code: string,
  message: string,
): Promise<void> {
  const body = await bodyOf<{ error: { code: string; message: string } }>(response);
  expect({ status: response.status, code: body.error.code, message: body.error.message }).toEqual({
    status,
    code,
    message,
  });
}

export interface AuditEntry {
  entityId: string;
  action: string;
  before: unknown;
  after: unknown;
}

/** Confere também autor, requestId e hash de IP em toda linha devolvida. */
export async function audits(entityType: string, userId: string): Promise<AuditEntry[]> {
  const rows = await all<{
    entity_id: string;
    action: string;
    actor_type: string;
    actor_id: string | null;
    before_json: string | null;
    after_json: string | null;
    request_id: string | null;
    ip_hash: string | null;
  }>('SELECT * FROM audit_log WHERE entity_type = ? ORDER BY rowid', entityType);
  return rows.map((row) => {
    expect(row.actor_type).toBe('user');
    expect(row.actor_id).toBe(userId);
    expect(row.request_id).toBeTruthy();
    expect(row.ip_hash).toBeTruthy();
    return {
      entityId: row.entity_id,
      action: row.action,
      before: row.before_json === null ? null : JSON.parse(row.before_json),
      after: row.after_json === null ? null : JSON.parse(row.after_json),
    };
  });
}
