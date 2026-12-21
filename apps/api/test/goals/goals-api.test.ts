import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean; truncated?: boolean };
}

interface GoalDto {
  id: string;
  areaKey: string;
  title: string;
  status: string;
  priority: number;
  archivedAt: string | null;
  version: number;
  progress: { percent: number | null; basis: string; algorithmVersion: string | null };
  attention: { score: number; level: string; reasons: { code: string }[] };
  studyLink: { linked: boolean; minutes: number; sessionCount: number };
  pendingMilestoneCount: number;
}

interface DetailDto {
  goal: GoalDto;
  milestones: { id: string; title: string; status: string; version: number }[];
  history: { id: number; action: string; changes: { field: string }[] }[];
}

async function today(client: Client): Promise<string> {
  const response = await client.request('/goals/dashboard');
  expect(response.status).toBe(200);
  return (await bodyOf<Envelope<{ date: string }>>(response)).data.date;
}

describe('API de Objetivos e Estratégia de Vida', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createGoal(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<GoalDto> {
    const response = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: {
        areaKey: 'career',
        title: `Objetivo ${key}`,
        status: 'active',
        priority: 3,
        ...overrides,
      },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<GoalDto>>(response)).data;
  }

  it('cria objetivo com proveniência, auditoria atômica e replay idempotente', async () => {
    const goal = await createGoal('criacao');

    const stored = await all<{ source_id: string; version: number; op_id: string }>(
      'SELECT source_id, version, created_operation_id AS op_id FROM goals WHERE id = ?',
      goal.id,
    );
    expect(stored).toEqual([{ source_id: 'src_manual', version: 1, op_id: expect.any(String) }]);
    expect(stored[0]?.op_id).toMatch(/^[A-Za-z0-9_-]+$/);
    const audits = await all<{ entity_type: string; action: string; request_id: string }>(
      "SELECT entity_type, action, request_id FROM audit_log WHERE entity_type = 'goal'",
    );
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ entity_type: 'goal', action: 'create' });

    const replay = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao' },
      json: { areaKey: 'career', title: 'Objetivo criacao', status: 'active', priority: 3 },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await all<{ id: string }>('SELECT id FROM goals')).toHaveLength(1);

    const duplicate = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'duplicado' },
      json: { areaKey: 'career', title: 'Objetivo criacao' },
    });
    expect(duplicate.status).toBe(409);
  });

  it('lista com filtros, busca, paginação por cursor e ordenação determinística', async () => {
    const base = await today(client);
    await createGoal('lista-a', { priority: 5, targetDate: base });
    await createGoal('lista-b', { areaKey: 'health', priority: 1 });
    await createGoal('lista-c', { priority: 4, title: 'Objetivo health especial' });

    const filtered = await client.request('/goals?area=career&q=health&limit=2');
    const firstPage = await bodyOf<Envelope<GoalDto[]>>(filtered);
    expect(filtered.status).toBe(200);
    expect(firstPage.data.map((goal) => goal.title)).toEqual(['Objetivo health especial']);
    expect(firstPage.meta.hasMore).toBe(false);

    const allResponse = await client.request('/goals?sort=priority&limit=2');
    const page1 = await bodyOf<Envelope<GoalDto[]>>(allResponse);
    expect(page1.data.map((goal) => goal.priority)).toEqual([5, 4]);
    expect(page1.meta.hasMore).toBe(true);
    expect(page1.meta.nextCursor).toBeTruthy();

    const page2Response = await client.request(
      `/goals?sort=priority&limit=2&cursor=${encodeURIComponent(page1.meta.nextCursor ?? '')}`,
    );
    const page2 = await bodyOf<Envelope<GoalDto[]>>(page2Response);
    expect(page2Response.status).toBe(200);
    expect(page2.data.map((goal) => goal.priority)).toEqual([1]);
    expect(page2.meta.hasMore).toBe(false);

    const status = await client.request('/goals?status=paused');
    expect((await bodyOf<Envelope<GoalDto[]>>(status)).data).toEqual([]);
  });

  it('exige If-Match, rejeita versão obsoleta e registra auditoria na edição', async () => {
    const goal = await createGoal('edicao');
    const response = await client.request(`/goals/${goal.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-1', 'If-Match': `"${goal.version}"` },
      json: { title: 'Objetivo editado', priority: 4 },
    });
    expect(response.status).toBe(200);
    const updated = (await bodyOf<Envelope<GoalDto>>(response)).data;
    expect(updated.version).toBe(goal.version + 1);
    expect(updated.title).toBe('Objetivo editado');

    const stale = await client.request(`/goals/${goal.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-2', 'If-Match': `"${goal.version}"` },
      json: { priority: 2 },
    });
    expect(stale.status).toBe(409);

    const missing = await client.request(`/goals/${goal.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-3' },
      json: { priority: 2 },
    });
    expect(missing.status).toBe(400);

    const history = await client.request(`/goals/${goal.id}`);
    const detail = await bodyOf<Envelope<DetailDto>>(history);
    expect(detail.data.history.map((entry) => entry.action)).toEqual(['update', 'create']);
    // Texto livre (título/descrição) fica fora da auditoria por política de segurança.
    expect(detail.data.history[0]?.changes.map((change) => change.field)).toEqual(
      expect.arrayContaining(['priority', 'version']),
    );
    const auditFields = await all<{ after_json: string }>(
      "SELECT after_json FROM audit_log WHERE entity_type = 'goal' AND action = 'update'",
    );
    expect(auditFields).toHaveLength(1);
    expect(auditFields[0]?.after_json).not.toContain('Objetivo editado');
  });

  it('conclui, reabre e arquiva com transição condicional e versão atualizada', async () => {
    const goal = await createGoal('ciclo');

    const complete = await client.request(`/goals/${goal.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-complete', 'If-Match': '1' },
    });
    expect(complete.status).toBe(200);
    const done = (await bodyOf<Envelope<GoalDto>>(complete)).data;
    expect(done).toMatchObject({ status: 'achieved', version: 2 });
    expect(done.progress.percent).toBe(100);

    const again = await client.request(`/goals/${goal.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-again', 'If-Match': '2' },
    });
    expect(again.status).toBe(409);

    const reopen = await client.request(`/goals/${goal.id}/reopen`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-reopen', 'If-Match': '2' },
    });
    expect(reopen.status).toBe(200);
    expect((await bodyOf<Envelope<GoalDto>>(reopen)).data).toMatchObject({
      status: 'active',
      version: 3,
    });

    const archive = await client.request(`/goals/${goal.id}/archive`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-archive', 'If-Match': '3' },
    });
    expect(archive.status).toBe(200);
    const archived = (await bodyOf<Envelope<GoalDto>>(archive)).data;
    expect(archived.version).toBe(4);
    expect(archived.archivedAt).not.toBeNull();

    const hidden = await bodyOf<Envelope<GoalDto[]>>(await client.request('/goals'));
    expect(hidden.data.some((item) => item.id === goal.id)).toBe(false);
    const visible = await bodyOf<Envelope<GoalDto[]>>(
      await client.request('/goals?includeArchived=true'),
    );
    expect(visible.data.some((item) => item.id === goal.id)).toBe(true);
  });

  it('gerencia marcos com versão própria e os consolida no painel uma vez', async () => {
    const base = await today(client);
    const goal = await createGoal('marcos', { targetDate: base });
    const created = await client.request(`/goals/${goal.id}/milestones`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'marco-1' },
      json: { title: 'Primeiro marco', dueDate: base, status: 'pending' },
    });
    expect(created.status).toBe(201);
    const milestone = (await bodyOf<Envelope<{ id: string; version: number }>>(created)).data;

    const updated = await client.request(`/goals/${goal.id}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'marco-2', 'If-Match': '1' },
      json: { status: 'completed' },
    });
    expect(updated.status).toBe(200);
    const completed = (
      await bodyOf<Envelope<{ status: string; completedAt: string | null }>>(updated)
    ).data;
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).not.toBeNull();

    const conflict = await client.request(`/goals/${goal.id}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'marco-3', 'If-Match': '1' },
      json: { status: 'pending' },
    });
    expect(conflict.status).toBe(409);

    const detail = await bodyOf<Envelope<DetailDto>>(await client.request(`/goals/${goal.id}`));
    expect(detail.data.goal.pendingMilestoneCount).toBe(0);
    expect(detail.data.milestones).toHaveLength(1);

    const dashboard = await bodyOf<Envelope<{ milestones: unknown[]; summary: { total: number } }>>(
      await client.request('/goals/dashboard'),
    );
    expect(dashboard.data.summary.total).toBe(1);
    expect(dashboard.data.milestones).toEqual([]);
  });

  it('calcula priorização explicável e separa fatos, métricas e recomendações', async () => {
    const base = await today(client);
    const goal = await createGoal('atencao', {
      priority: 5,
      targetDate: base,
      manualProgress: 20,
    });
    expect(goal.attention.score).toBeGreaterThan(0);
    expect(goal.attention.reasons.map((reason) => reason.code)).toEqual(
      expect.arrayContaining(['HIGH_PRIORITY', 'DUE_TODAY']),
    );
    expect(goal.progress).toMatchObject({ percent: 20, basis: 'manual' });

    const dashboard = await bodyOf<
      Envelope<{
        attention: { id: string; score: number; reasons: unknown[] }[];
        studies: { linkedGoals: number; totalMinutes: number };
        algorithms: { attention: string; goalProgress: string };
        summary: { total: number };
      }>
    >(await client.request('/goals/dashboard'));
    expect(dashboard.data.attention[0]?.id).toBe(goal.id);
    expect(dashboard.data.attention[0]?.reasons.length).toBeGreaterThan(0);
    expect(dashboard.data.algorithms.attention).toMatch(/^goal-attention-v/);
    expect(dashboard.data.studies.linkedGoals).toBe(0);
  });

  it('bloqueia acesso sem sessão, CSRF ausente e entradas inválidas', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request('/goals')).status).toBe(401);

    const noCsrf = await client.request('/goals', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Idempotency-Key': 'sem-csrf' },
      json: { areaKey: 'career', title: 'Sem CSRF' },
    });
    expect(noCsrf.status).toBe(403);

    const invalid = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'invalido' },
      json: { areaKey: 'inexistente', title: 'Área inválida' },
    });
    expect(invalid.status).toBe(404);

    const malformed = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'malformado' },
      json: { areaKey: 'career', title: '', priority: 9 },
    });
    expect(malformed.status).toBe(400);

    const badQuery = await client.request('/goals?limit=201');
    expect(badQuery.status).toBe(400);

    const missing = await client.request('/goals/0193a4d0-0000-7000-8000-0000000000ff');
    expect(missing.status).toBe(404);
  });
});
