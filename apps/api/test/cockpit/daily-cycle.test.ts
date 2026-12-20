import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { localDateFor } from '@personal-os/domain';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean; truncated?: boolean };
}

interface TaskDto {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  completedAt: string | null;
  version: number;
  overdue: boolean;
  dependencyState: string;
  executable: boolean;
}

interface ExecutionDashboardDto {
  date: string;
  timezone: string;
  signals: {
    completedTasksToday: number;
    dueToday: number;
    overdueTasks: number;
    blockedTasks: number;
  };
  nextAction: { taskId: string } | null;
  truncated: boolean;
}

interface ObservationDto {
  id: string;
  kind: string;
  title: string;
  content: string | null;
  localDate: string;
  relatedTaskId: string | null;
  sourceId: string;
  status: string;
  version: number;
  confidence: number | null;
}

const TIMEZONE = 'America/Sao_Paulo';

function localDateOf(instant: string): string {
  const ms = Date.parse(instant);
  if (!Number.isFinite(ms)) throw new Error(`Instant inválido: ${instant}`);
  return localDateFor(ms, TIMEZONE);
}

describe('Cockpit — ciclo operacional diário (API real)', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createTask(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<TaskDto> {
    const response = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': `ciclo-tarefa-${key}` },
      json: { title: `Tarefa do ciclo ${key}`, ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<TaskDto>>(response)).data;
  }

  async function listTasks(query: string): Promise<Envelope<TaskDto[]>> {
    const response = await client.request(`/tasks${query}`);
    expect(response.status).toBe(200);
    return bodyOf<Envelope<TaskDto[]>>(response);
  }

  async function executionDashboard(date: string): Promise<ExecutionDashboardDto> {
    const response = await client.request(`/execution/dashboard?date=${date}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<ExecutionDashboardDto>>(response)).data;
  }

  it('cria, consulta, inicia, conclui, observa e relê indicadores atualizados', async () => {
    const now = new Date();
    const today = localDateOf(now.toISOString());

    // Abre o Cockpit com fontes vazias antes de qualquer registro.
    const vazio = await executionDashboard(today);
    expect(vazio).toMatchObject({
      date: today,
      timezone: TIMEZONE,
      signals: {
        completedTasksToday: 0,
        dueToday: 0,
        overdueTasks: 0,
        blockedTasks: 0,
      },
      nextAction: null,
    });
    expect((await listTasks(`?limit=200`)).data).toEqual([]);
    const observationsBefore = await client.request(
      `/observations?from=${today}&to=${today}&limit=5`,
    );
    expect(observationsBefore.status).toBe(200);
    expect((await bodyOf<Envelope<ObservationDto[]>>(observationsBefore)).data).toEqual([]);

    // 1. Cria a tarefa para hoje pelo contrato existente.
    const created = await createTask('diario', {
      status: 'todo',
      priority: 'high',
      dueDate: today,
      estimateMinutes: 30,
    });
    expect(created).toMatchObject({
      status: 'todo',
      dueDate: today,
      version: 1,
      completedAt: null,
    });

    // 2. Consulta a lista com o filtro de prazo do dia.
    const dueToday = await listTasks(`?dueBefore=${today}&dueAfter=${today}&limit=200`);
    expect(dueToday.data.map((task) => task.id)).toEqual([created.id]);
    expect(dueToday.data[0]).toMatchObject({
      status: 'todo',
      dueDate: today,
      overdue: false,
    });

    // 3. Inicia a tarefa com versão e idempotência.
    const start = await client.request(`/tasks/${created.id}`, {
      method: 'PATCH',
      headers: {
        'Idempotency-Key': 'ciclo-iniciar-tarefa',
        'If-Match': `"${created.version}"`,
      },
      json: { status: 'in_progress', version: created.version },
    });
    expect(start.status).toBe(200);
    const inProgress = (await bodyOf<Envelope<TaskDto>>(start)).data;
    expect(inProgress).toMatchObject({ status: 'in_progress', version: 2 });

    // 4. Conclui a tarefa; repetitions com a mesma chave não duplicam mutação.
    const complete = await client.request(`/tasks/${created.id}/complete`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': 'ciclo-concluir-tarefa',
        'If-Match': `"${inProgress.version}"`,
      },
      json: { version: inProgress.version },
    });
    expect(complete.status).toBe(200);
    const completed = (await bodyOf<Envelope<TaskDto>>(complete)).data;
    expect(completed).toMatchObject({ status: 'completed', version: 3 });
    expect(completed.completedAt).not.toBeNull();

    const replay = await client.request(`/tasks/${created.id}/complete`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': 'ciclo-concluir-tarefa',
        'If-Match': `"${inProgress.version}"`,
      },
      json: { version: inProgress.version },
    });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');

    const duplicate = await client.request(`/tasks/${created.id}/complete`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': 'ciclo-concluir-duplicado',
        'If-Match': `"${completed.version}"`,
      },
      json: { version: completed.version },
    });
    expect(duplicate.status).toBe(409);

    // 5. O resultado atualizado aparece na execução e na lista de tarefas.
    const afterTask = await executionDashboard(today);
    expect(afterTask.signals.completedTasksToday).toBe(1);
    expect(afterTask.signals.dueToday).toBe(0);
    expect(afterTask.nextAction).toBeNull();

    const completedList = await listTasks(`?status=completed&limit=200`);
    expect(completedList.data.map((task) => task.id)).toEqual([created.id]);

    // 6. Registra observação vinculada à tarefa pelo mesmo contrato compartilhado.
    const observedAt = now.toISOString();
    const observationBody = {
      kind: 'observed_result',
      title: 'Resultado do ciclo diário',
      content: 'Tarefa concluída e resultado conferido.',
      observedAt,
      timezone: TIMEZONE,
      relatedTaskId: created.id,
    };
    const observationRes = await client.request('/observations', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-observacao-resultado' },
      json: observationBody,
    });
    expect(observationRes.status).toBe(201);
    const observation = (await bodyOf<Envelope<ObservationDto>>(observationRes)).data;
    expect(observation).toMatchObject({
      kind: 'observed_result',
      title: 'Resultado do ciclo diário',
      content: 'Tarefa concluída e resultado conferido.',
      localDate: today,
      relatedTaskId: created.id,
      sourceId: 'src_manual',
      status: 'active',
      confidence: null,
      version: 1,
    });

    const observationReplay = await client.request('/observations', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'ciclo-observacao-resultado' },
      json: observationBody,
    });
    expect(observationReplay.status).toBe(201);
    expect(observationReplay.headers.get('Idempotent-Replayed')).toBe('true');

    // 7. Retorna ao Cockpit: observação do dia e vínculo com a tarefa estão disponíveis.
    const observationsToday = await client.request(
      `/observations?from=${today}&to=${today}&limit=5`,
    );
    expect(observationsToday.status).toBe(200);
    const todayItems = await bodyOf<Envelope<ObservationDto[]>>(observationsToday);
    expect(todayItems.data.map((item) => item.id)).toContain(observation.id);
    expect(todayItems.data.find((item) => item.id === observation.id)).toMatchObject({
      relatedTaskId: created.id,
      localDate: today,
      kind: 'observed_result',
    });

    const linked = await client.request(
      `/observations?relatedTaskId=${created.id}&from=${today}&to=${today}&limit=5`,
    );
    expect(linked.status).toBe(200);
    expect((await bodyOf<Envelope<ObservationDto[]>>(linked)).data.map((item) => item.id)).toEqual([
      observation.id,
    ]);

    const summary = await client.request(`/observations/summary?from=${today}&to=${today}`);
    expect(summary.status).toBe(200);
    const summaryBody = await bodyOf<Envelope<{ totalObservations: number }>>(summary);
    expect(summaryBody.data.totalObservations).toBe(1);

    // 8. Proveniência, auditoria e histórico permanecem no servidor.
    const taskAudit = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'task' AND entity_id = ?",
      created.id,
    );
    expect(taskAudit.length).toBeGreaterThanOrEqual(3);
    const observationAudit = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'personal_observation' AND entity_id = ?",
      observation.id,
    );
    expect(observationAudit.length).toBeGreaterThanOrEqual(1);
  });

  it('mantém auth, CSRF, validação e limites nas rotas usadas pelo Cockpit', async () => {
    const today = localDateFor(Date.now(), TIMEZONE);
    const task = await createTask('protecao', { priority: 'medium', dueDate: today });
    const anonymous = await newClient();

    expect((await anonymous.request('/tasks')).status).toBe(401);
    expect((await anonymous.request(`/tasks/${task.id}`)).status).toBe(401);
    expect((await anonymous.request(`/execution/dashboard?date=${today}`)).status).toBe(401);
    expect((await anonymous.request(`/observations?from=${today}&to=${today}`)).status).toBe(401);
    expect(
      (
        await anonymous.request('/observations', {
          method: 'POST',
          headers: { 'Idempotency-Key': 'anonimo' },
          json: {
            kind: 'executed',
            title: 'Anônima',
            observedAt: new Date().toISOString(),
            timezone: TIMEZONE,
          },
        })
      ).status,
    ).toBe(401);

    const noCsrf = await client.request('/observations', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Idempotency-Key': 'sem-csrf' },
      json: {
        kind: 'executed',
        title: 'Sem CSRF',
        observedAt: new Date().toISOString(),
        timezone: TIMEZONE,
      },
    });
    expect(noCsrf.status).toBe(403);

    const extraField = await client.request('/observations', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'campo-extra' },
      json: {
        kind: 'executed',
        title: 'Campo extra',
        observedAt: new Date().toISOString(),
        timezone: TIMEZONE,
        campoNaoContratado: true,
      },
    });
    expect(extraField.status).toBe(400);

    const inferenceWithoutConfidence = await client.request('/observations', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'inferencia-invalida' },
      json: {
        kind: 'inference',
        title: 'Inferência sem confiança',
        observedAt: new Date().toISOString(),
        timezone: TIMEZONE,
      },
    });
    expect(inferenceWithoutConfidence.status).toBe(400);

    expect((await client.request('/observations?limit=201')).status).toBe(400);
    expect((await client.request(`/observations?relatedTaskId=${'x'.repeat(65)}`)).status).toBe(
      400,
    );
    expect((await client.request(`/observations?campoExtra=1`)).status).toBe(400);
    expect((await client.request(`/execution/dashboard?date=2026-02-30`)).status).toBe(400);
    expect((await client.request('/tasks?limit=201')).status).toBe(400);

    const staleComplete = await client.request(`/tasks/${task.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'versao-antiga', 'If-Match': '"99"' },
      json: { version: 99 },
    });
    expect(staleComplete.status).toBe(409);
    expect((await listTasks(`?status=todo`)).data.map((item) => item.id)).toContain(task.id);
  });
});
