import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { localDateFor } from '@personal-os/domain';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyExecutionSchema, executeSql, resetDatabase, run } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean };
}

interface ProjectDetailDto {
  id: string;
  title: string;
  status: string;
  version: number;
  milestones: Array<{ id: string; title: string }>;
}

interface TaskDto {
  id: string;
  title: string;
  status: string;
  projectId: string | null;
  version: number;
  createdAt: string;
}

interface DashboardDto {
  date: string;
  timezone: string;
  generatedAt: string;
  signals: Record<string, number>;
  nextAction: {
    taskId: string;
    reasonCodes: string[];
    explanation: string;
    algorithmVersion: string;
  } | null;
  risks: Array<{
    kind: string;
    entityId: string;
    severity: string;
    dueDate: string | null;
    reasons: string[];
    algorithmVersion: string;
  }>;
  projects: Array<{
    id: string;
    title: string;
    status: string;
    progress: { percent: number | null; basis: string };
    activityState: string;
    daysSinceActivity: number | null;
  }>;
  algorithms: Record<string, string>;
  truncated: boolean;
}

interface TimelineEventDto {
  id: string;
  kind: string;
  occurredAt: string;
  projectId: string | null;
  entityId: string;
  title: string;
  detail: string | null;
  status: string | null;
}

const DATA_EXPLICITA = '2026-11-22';
const PASSADO = '2020-01-01';
const FUTURO = '2999-12-31';
const ANTIGAMENTE = '2020-01-01T00:00:00.000Z';
const TIMEZONE = 'America/Sao_Paulo';

/** O contrato usa `local_date`: recortar o ISO em UTC troca o dia após as 21h. */
function localDateOf(instant: string): string {
  const ms = Date.parse(instant);
  if (!Number.isFinite(ms)) throw new Error(`Instant inválido no teste: ${instant}`);
  return localDateFor(ms, TIMEZONE);
}

describe('API de Execução da Entrega 14', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyExecutionSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createProject(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<ProjectDetailDto> {
    const response = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': `execucao-projeto-${key}` },
      json: { title: `Projeto de execução ${key}`, status: 'active', ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<ProjectDetailDto>>(response)).data;
  }

  async function createTask(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<TaskDto> {
    const response = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': `execucao-tarefa-${key}` },
      json: { title: `Tarefa de execução ${key}`, ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<TaskDto>>(response)).data;
  }

  async function getDashboard(params: Record<string, string>): Promise<DashboardDto> {
    const query = new URLSearchParams(params).toString();
    const response = await client.request(`/execution/dashboard?${query}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<DashboardDto>>(response)).data;
  }

  async function getTimelinePage(path: string): Promise<Envelope<TimelineEventDto[]>> {
    const response = await client.request(path);
    expect(response.status).toBe(200);
    return bodyOf<Envelope<TimelineEventDto[]>>(response);
  }

  it('rejeita acesso sem sessão e parâmetros de consulta inválidos', async () => {
    const anonimo = await newClient();
    expect((await anonimo.request('/execution/dashboard')).status).toBe(401);
    expect((await anonimo.request('/execution/timeline')).status).toBe(401);

    expect((await client.request('/execution/dashboard?date=2026-02-30')).status).toBe(400);
    expect((await client.request('/execution/dashboard?date=22/11/2026')).status).toBe(400);
    expect((await client.request('/execution/dashboard?projectId=invalido')).status).toBe(400);
    expect((await client.request('/execution/dashboard?campoExtra=1')).status).toBe(400);

    expect((await client.request('/execution/timeline?limit=201')).status).toBe(400);
    expect((await client.request('/execution/timeline?from=2026-02-30')).status).toBe(400);
    expect((await client.request('/execution/timeline?cursor=invalido')).status).toBe(400);
    expect((await client.request('/execution/timeline?from=2026-11-23&to=2026-11-22')).status).toBe(
      400,
    );
    expect((await client.request('/execution/timeline?projectId=invalido')).status).toBe(400);
  });

  it('projeta sinais reais, próxima ação determinística, riscos e progresso', async () => {
    const projeto = await createProject('painel', {
      milestones: [{ title: 'Marco vencido de teste', dueDate: PASSADO, position: 0 }],
    });
    const concluida = await createTask('painel-concluida', {
      projectId: projeto.id,
      status: 'completed',
      priority: 'low',
      dueDate: FUTURO,
    });
    const data = localDateOf(concluida.createdAt);
    const semPrazo = await createTask('painel-sem-prazo', {
      projectId: projeto.id,
      status: 'todo',
      priority: 'medium',
    });
    const atrasada = await createTask('painel-atrasada', {
      projectId: projeto.id,
      status: 'todo',
      priority: 'high',
      dueDate: PASSADO,
    });
    await createTask('painel-dependente', {
      projectId: projeto.id,
      status: 'todo',
      priority: 'medium',
      dueDate: FUTURO,
      dependencyIds: [semPrazo.id],
    });
    const semTarefas = await createProject('painel-sem-tarefas', { status: 'planned' });

    const painel = await getDashboard({ date: data });
    expect(painel).toMatchObject({
      date: data,
      timezone: 'America/Sao_Paulo',
      signals: {
        activeProjects: 1,
        stalledProjects: 0,
        overdueTasks: 1,
        blockedTasks: 1,
        executableTasks: 2,
        completedTasksToday: 1,
        dueToday: 0,
        overdueMilestones: 1,
        projectsWithoutTasks: 1,
      },
      truncated: false,
    });
    expect(painel.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(painel.algorithms).toEqual({
      progress: 'project-progress-v1',
      activity: 'project-activity-v1',
      blocking: 'task-blocking-v1',
      nextAction: 'next-action-v1',
      risk: 'execution-risk-v1',
    });

    expect(painel.nextAction).not.toBeNull();
    expect(painel.nextAction?.taskId).toBe(atrasada.id);
    expect(painel.nextAction?.reasonCodes).toEqual(
      expect.arrayContaining(['OVERDUE', 'HIGH_PRIORITY']),
    );
    expect(painel.nextAction?.explanation).toContain('atrasada');
    expect(painel.nextAction?.explanation).toContain('high');
    expect(painel.nextAction?.algorithmVersion).toBe('next-action-v1');

    expect(painel.risks).toHaveLength(3);
    expect(painel.risks.map((risco) => risco.kind)).toEqual(
      expect.arrayContaining(['OVERDUE_TASK', 'BLOCKED_TASK', 'OVERDUE_MILESTONE']),
    );
    expect(painel.risks.find((risco) => risco.kind === 'OVERDUE_TASK')).toMatchObject({
      entityId: atrasada.id,
      severity: 'high',
      dueDate: PASSADO,
      algorithmVersion: 'execution-risk-v1',
    });

    const resumoProjeto = painel.projects.find((item) => item.id === projeto.id);
    const resumoVazio = painel.projects.find((item) => item.id === semTarefas.id);
    expect(resumoProjeto?.progress).toEqual({ percent: 25, basis: 'tasks' });
    expect(resumoVazio?.progress).toEqual({ percent: null, basis: 'none' });
    expect(resumoProjeto?.activityState).toBe('active');

    const escopo = await getDashboard({ date: data, projectId: semTarefas.id });
    expect(escopo.projects.map((item) => item.id)).toEqual([semTarefas.id]);
    expect(escopo.risks).toEqual([]);
  });

  it('marca projeto parado e usa o sinal na próxima ação sem gravar projeções', async () => {
    const projeto = await createProject('parado', { status: 'active' });
    const tarefa = await createTask('parado-tarefa', {
      projectId: projeto.id,
      status: 'todo',
      priority: 'high',
    });
    await run('UPDATE projects SET updated_at = ? WHERE id = ?', ANTIGAMENTE, projeto.id);
    await run(
      'UPDATE tasks SET created_at = ?, updated_at = ?, completed_at = NULL WHERE id = ?',
      ANTIGAMENTE,
      ANTIGAMENTE,
      tarefa.id,
    );

    const painel = await getDashboard({ date: DATA_EXPLICITA, projectId: projeto.id });
    expect(painel.signals.stalledProjects).toBe(1);
    expect(painel.signals.activeProjects).toBe(1);
    expect(painel.risks.map((risco) => risco.kind)).toContain('STALLED_PROJECT');
    expect(painel.risks.find((risco) => risco.kind === 'STALLED_PROJECT')?.entityId).toBe(
      projeto.id,
    );
    expect(painel.nextAction?.taskId).toBe(tarefa.id);
    expect(painel.nextAction?.reasonCodes).toContain('STALLED_PROJECT');
    expect(painel.projects[0]).toMatchObject({ id: projeto.id, activityState: 'stalled' });
    expect(painel.projects[0]?.daysSinceActivity ?? 0).toBeGreaterThan(14);
    expect(
      await all<{ id: string }>(
        "SELECT id FROM audit_log WHERE entity_type = 'project' AND action = 'update'",
      ),
    ).toEqual([]);
  });

  it('exclui canceladas do progresso e distingue ausência de dados de conclusão explícita', async () => {
    const projeto = await createProject('progresso', { status: 'active' });

    let painel = await getDashboard({ date: DATA_EXPLICITA, projectId: projeto.id });
    expect(painel.projects[0]?.progress).toEqual({ percent: null, basis: 'none' });

    await createTask('progresso-cancelada', { projectId: projeto.id, status: 'cancelled' });
    painel = await getDashboard({ date: DATA_EXPLICITA, projectId: projeto.id });
    expect(painel.projects[0]?.progress).toEqual({ percent: null, basis: 'none' });

    await createTask('progresso-concluida', { projectId: projeto.id, status: 'completed' });
    painel = await getDashboard({ date: DATA_EXPLICITA, projectId: projeto.id });
    expect(painel.projects[0]?.progress).toEqual({ percent: 100, basis: 'tasks' });

    const concluido = await createProject('progresso-status', { status: 'completed' });
    painel = await getDashboard({ date: DATA_EXPLICITA, projectId: concluido.id });
    expect(painel.projects[0]?.progress).toEqual({ percent: 100, basis: 'status' });
  });

  it('devolve formato degradado quando vazio e sinaliza leitura truncada', async () => {
    const vazio = await getDashboard({ date: DATA_EXPLICITA });
    expect(vazio).toMatchObject({
      date: DATA_EXPLICITA,
      timezone: 'America/Sao_Paulo',
      signals: {
        activeProjects: 0,
        stalledProjects: 0,
        overdueTasks: 0,
        blockedTasks: 0,
        executableTasks: 0,
        completedTasksToday: 0,
        dueToday: 0,
        overdueMilestones: 0,
        projectsWithoutTasks: 0,
      },
      nextAction: null,
      risks: [],
      projects: [],
      truncated: false,
    });

    for (let indice = 1; indice <= 201; indice += 1) {
      const id = `00000000-0000-7000-8000-${indice.toString(16).padStart(12, '0')}`;
      await run(
        'INSERT INTO projects (id, title, status, priority, source_id, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id,
        `Projeto em lote ${indice}`,
        'active',
        'medium',
        'src_manual',
        1,
        `${DATA_EXPLICITA}T00:00:00.000Z`,
        `${DATA_EXPLICITA}T00:00:00.000Z`,
      );
    }

    const cheio = await getDashboard({ date: DATA_EXPLICITA });
    expect(cheio.truncated).toBe(true);
    expect(cheio.projects).toHaveLength(200);
    expect(cheio.algorithms).toEqual(vazio.algorithms);
  });

  it('pagina a linha do tempo por cursor e filtra por projeto e intervalo de datas', async () => {
    const projeto = await createProject('linha-do-tempo', { status: 'active' });
    const marcoResponse = await client.request(`/projects/${projeto.id}/milestones`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': 'execucao-marco-linha',
        'If-Match': `"${projeto.version}"`,
      },
      json: { title: 'Marco da linha do tempo', version: projeto.version },
    });
    expect(marcoResponse.status).toBe(201);
    const marco = (await bodyOf<Envelope<{ id: string }>>(marcoResponse)).data;
    const tarefa = await createTask('linha-do-tempo', { projectId: projeto.id, status: 'todo' });

    const marcoConcluido = await client.request(`/projects/${projeto.id}/milestones/${marco.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'execucao-marco-concluido', 'If-Match': '"1"' },
      json: { status: 'completed', version: 1 },
    });
    expect(marcoConcluido.status).toBe(200);

    const tarefaConcluida = await client.request(`/tasks/${tarefa.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'execucao-tarefa-concluida', 'If-Match': '"1"' },
      json: { version: 1 },
    });
    expect(tarefaConcluida.status).toBe(200);

    const primeira = await getTimelinePage('/execution/timeline?limit=2');
    expect(primeira.data).toHaveLength(2);
    expect(primeira.meta.hasMore).toBe(true);
    expect(primeira.meta.nextCursor).toMatch(/^event:[0-9a-f-]{36}$/);

    const segunda = await getTimelinePage(
      `/execution/timeline?limit=2&cursor=${encodeURIComponent(primeira.meta.nextCursor ?? '')}`,
    );
    expect(segunda.data).toHaveLength(2);
    expect(segunda.data.map((evento) => evento.id)).not.toEqual(
      primeira.data.map((evento) => evento.id),
    );

    const eventos = [...primeira.data, ...segunda.data];
    let cursor = segunda.meta.nextCursor;
    for (let pagina = 0; cursor !== undefined && pagina < 10; pagina += 1) {
      const proxima = await getTimelinePage(
        `/execution/timeline?limit=2&cursor=${encodeURIComponent(cursor)}`,
      );
      eventos.push(...proxima.data);
      cursor = proxima.meta.nextCursor;
    }

    expect(eventos.length).toBeGreaterThanOrEqual(5);
    expect(new Set(eventos.map((evento) => evento.id)).size).toBe(eventos.length);
    expect(eventos.map((evento) => evento.kind)).toEqual(
      expect.arrayContaining(['project', 'milestone', 'task', 'completion']),
    );
    expect(eventos.every((evento) => evento.projectId === projeto.id)).toBe(true);
    const primeiroEvento = primeira.data[0];
    const segundoEvento = segunda.data[0];
    if (primeiroEvento === undefined || segundoEvento === undefined) {
      throw new Error('As páginas da timeline deveriam conter eventos.');
    }
    expect(primeiroEvento.occurredAt >= segundoEvento.occurredAt).toBe(true);

    const data = localDateOf(primeira.data[0]?.occurredAt ?? `${DATA_EXPLICITA}T00:00:00.000Z`);
    const porProjeto = await getTimelinePage(
      `/execution/timeline?projectId=${projeto.id}&limit=200`,
    );
    expect(porProjeto.data.map((evento) => evento.id)).toEqual(eventos.map((evento) => evento.id));

    const porIntervalo = await getTimelinePage(
      `/execution/timeline?from=${data}&to=${FUTURO}&limit=200`,
    );
    expect(porIntervalo.data.map((evento) => evento.id)).toEqual(
      eventos.map((evento) => evento.id),
    );
  });
});
