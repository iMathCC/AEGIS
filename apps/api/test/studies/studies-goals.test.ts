import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean };
}

interface DashboardDto {
  truncated: boolean;
  period: { from: string; to: string; previousFrom: string; previousTo: string };
  summary: { totalMinutes: number; sessionCount: number; daysStudied: number };
  byCourse: {
    courseId: string | null;
    title: string | null;
    minutes: number;
    sessionCount: number;
  }[];
  comparison: {
    totalMinutes: {
      current: number;
      previous: number;
      difference: number;
      changePercent: number | null;
    };
  };
  goals: {
    id: string;
    targetMinutes: number;
    progress: {
      percent: number | null;
      basis: string;
      algorithmVersion: string | null;
      truncated: boolean;
    };
    progressSeries: { date: string; value: number | null }[];
  }[];
}

const RANGE = 'from=2026-11-01&to=2026-11-30';

describe('metas e indicadores de Estudos', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createCourse(title = 'Algoritmos'): Promise<string> {
    const response = await client.request('/studies/courses', {
      method: 'POST',
      headers: { 'Idempotency-Key': `curso-${title}` },
      json: { title, status: 'active' },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data.id;
  }

  async function createSession(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<void> {
    const response = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: {
        topic: 'Revisão',
        startedAt: '2026-11-21T02:30:00.000Z',
        timezone: 'America/Sao_Paulo',
        durationMinutes: 45,
        ...overrides,
      },
    });
    expect(response.status).toBe(201);
  }

  async function createGoal(key = 'meta-1'): Promise<string> {
    const response = await client.request('/studies/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: {
        title: 'Estudar 100 minutos',
        startDate: '2026-11-01',
        targetDate: '2026-11-30',
        targetMinutes: 100,
      },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data.id;
  }

  it('cria meta com vínculo à métrica, auditoria atômica e replay idempotente', async () => {
    const id = await createGoal();
    const goalMetrics = await all<{
      goal_id: string;
      baseline_value: number;
      target_value: number;
      direction: string;
    }>(
      'SELECT goal_id, baseline_value, target_value, direction FROM goal_metrics WHERE goal_id = ?',
      id,
    );
    expect(goalMetrics).toEqual([
      { goal_id: id, baseline_value: 0, target_value: 100, direction: 'increase' },
    ]);
    const audits = await all<{ entity_type: string; action: string }>(
      "SELECT entity_type, action FROM audit_log WHERE entity_type = 'goal'",
    );
    expect(audits).toEqual([{ entity_type: 'goal', action: 'create' }]);

    const replay = await client.request('/studies/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'meta-1' },
      json: {
        title: 'Estudar 100 minutos',
        startDate: '2026-11-01',
        targetDate: '2026-11-30',
        targetMinutes: 100,
      },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await all<{ id: string }>('SELECT id FROM goals')).toHaveLength(1);

    const duplicate = await client.request('/studies/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'meta-duplicada' },
      json: {
        title: 'Estudar 100 minutos',
        startDate: '2026-11-01',
        targetDate: '2026-11-30',
        targetMinutes: 100,
      },
    });
    expect(duplicate.status).toBe(409);
    expect(await all<{ id: string }>('SELECT id FROM goals')).toHaveLength(1);
  });

  it('deriva resumo, tempo por curso e progresso da meta de observações reais', async () => {
    const courseId = await createCourse();
    await createGoal();
    await createSession('sessao-1', { courseId });

    const response = await client.request(`/studies/dashboard?${RANGE}`);
    expect(response.status).toBe(200);
    const dashboard = (await bodyOf<Envelope<DashboardDto>>(response)).data;

    expect(dashboard.summary).toMatchObject({
      totalMinutes: 45,
      sessionCount: 1,
      daysStudied: 1,
    });
    expect(dashboard.byCourse).toEqual([
      { courseId, title: 'Algoritmos', minutes: 45, sessionCount: 1 },
    ]);
    expect(dashboard.goals[0]?.progress).toMatchObject({
      percent: 45,
      basis: 'metrics',
      algorithmVersion: 'goal-minutes-progress-v1',
    });
    expect(dashboard.goals[0]?.progressSeries).toContainEqual({
      date: '2026-11-20',
      value: 45,
      sampleCount: 1,
    });
    expect(dashboard.comparison.totalMinutes.changePercent).toBeNull();
    expect(dashboard.truncated).toBe(false);
    expect(dashboard.goals[0]?.progress.truncated).toBe(false);
    expect(Object.keys(dashboard.comparison).sort()).toEqual([
      'daysStudied',
      'sessionCount',
      'totalMinutes',
    ]);
    const raw = (await (await client.request(`/studies/dashboard?${RANGE}`)).json()) as {
      data: { comparison: Record<string, unknown> };
    };
    expect(Object.keys(raw.data.comparison).sort()).toEqual([
      'daysStudied',
      'sessionCount',
      'totalMinutes',
    ]);
  });

  it('mantém progresso sem dados como null quando a meta não tem observações', async () => {
    await createGoal();
    const response = await client.request(`/studies/dashboard?${RANGE}`);
    expect(response.status).toBe(200);
    const dashboard = (await bodyOf<Envelope<DashboardDto>>(response)).data;
    expect(dashboard.goals[0]?.progress).toMatchObject({
      percent: null,
      basis: 'unavailable',
      algorithmVersion: null,
    });
    // A série mantém um ponto por dia, com valor null, para não mascarar lacunas.
    expect(dashboard.goals[0]?.progressSeries).toHaveLength(30);
    expect(dashboard.goals[0]?.progressSeries.every((point) => point.value === null)).toBe(true);
  });

  it('compara com o período imediatamente anterior sem sobrepor datas', async () => {
    await createSession('sessao-anterior', {
      topic: 'Sessão anterior',
      startedAt: '2026-10-16T12:00:00.000Z',
      durationMinutes: 30,
    });
    await createSession('sessao-atual');

    const response = await client.request(`/studies/dashboard?${RANGE}`);
    const dashboard = (await bodyOf<Envelope<DashboardDto>>(response)).data;
    expect(dashboard.period.previousFrom).toBe('2026-10-02');
    expect(dashboard.period.previousTo).toBe('2026-10-31');
    expect(dashboard.comparison.totalMinutes).toEqual({
      current: 45,
      previous: 30,
      difference: 15,
      changePercent: 50,
    });
  });

  it('aplica filtros por curso, rejeita parâmetros desconhecidos e datas impossíveis', async () => {
    const courseId = await createCourse();
    await createGoal();
    await createSession('sessao-filtrada', { courseId });
    await createSession('sessao-sem-curso');

    const filtered = await client.request(
      `/studies/dashboard?${RANGE}&courseId=${encodeURIComponent(courseId)}`,
    );
    expect(filtered.status).toBe(200);
    const dashboard = (await bodyOf<Envelope<DashboardDto>>(filtered)).data;
    expect(dashboard.summary.totalMinutes).toBe(45);
    expect(dashboard.byCourse).toHaveLength(1);
    // O filtro de curso não afeta metas, que pertencem à área de Estudos.
    expect(dashboard.goals[0]?.progress.percent).toBe(90);

    expect((await client.request(`/studies/dashboard?${RANGE}&offset=1`)).status).toBe(400);
    expect((await client.request(`/studies/goals?${RANGE}&courseId=${courseId}`)).status).toBe(400);
    expect((await client.request('/studies/dashboard?from=2026-02-30&to=2026-03-30')).status).toBe(
      400,
    );
    expect((await client.request('/studies/dashboard?from=2026-11-30&to=2026-11-01')).status).toBe(
      400,
    );
    expect((await client.request(`/studies/dashboard?${RANGE}&courseId=inexistente`)).status).toBe(
      404,
    );
  });

  it('expõe metas, séries semanais e paginação por cursor', async () => {
    await createGoal();
    await createSession('sessao-serie');
    await createSession('sessao-segunda', { topic: 'Segunda sessão' });

    const goals = await client.request(`/studies/goals?${RANGE}`);
    expect((await bodyOf<Envelope<unknown[]>>(goals)).data).toHaveLength(1);

    const series = await client.request(`/studies/series?${RANGE}&granularity=week`);
    const seriesData = (
      await bodyOf<
        Envelope<{ points: { date: string; value: number | null; sampleCount: number }[] }>
      >(series)
    ).data;
    expect(seriesData.points).toContainEqual({
      date: '2026-11-16',
      value: 90,
      sampleCount: 2,
    });

    const page = await client.request(`/studies/sessions?${RANGE}&limit=1`);
    const pageBody = await bodyOf<Envelope<unknown[]>>(page);
    expect(pageBody.data).toHaveLength(1);
    expect(pageBody.meta.hasMore).toBe(true);
    expect(pageBody.meta.nextCursor).toBeTruthy();

    const next = await client.request(
      `/studies/sessions?${RANGE}&limit=1&cursor=${encodeURIComponent(pageBody.meta.nextCursor ?? '')}`,
    );
    const nextBody = await bodyOf<Envelope<{ id: string }[]>>(next);
    expect(nextBody.data).toHaveLength(1);
    expect(nextBody.data[0]?.id).not.toBe((pageBody.data as { id: string }[])[0]?.id);
    expect(nextBody.meta.hasMore).toBe(false);
  });

  it('sinaliza dados parciais quando o limite de observações é atingido', async () => {
    await createGoal();
    const metric = await all<{ id: string }>("SELECT id FROM metrics WHERE key = 'study_minutes'");
    expect(metric).toHaveLength(1);
    // Uma única inserção recursiva evita 10.001 statements e mantém o teste rápido.
    await executeSql(`
      WITH RECURSIVE seq(n) AS (
        SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 10001
      )
      INSERT INTO metric_observations
        (id, metric_id, observed_at, local_date, timezone, value_num, sample_marker,
         source_id, dedupe_key, algorithm_version, created_at)
      SELECT
        printf('01940d0a-0000-7000-8000-%012d', n), '${metric[0]?.id}',
        '2026-11-15T12:00:00.000Z', '2026-11-15', 'UTC', 1, 'carga',
        'src_calculation', 'carga-' || n, 'study-minutes-v1', '2026-11-21T00:00:00.000Z'
      FROM seq
    `);

    const dashboardResponse = await client.request(`/studies/dashboard?${RANGE}`);
    const dashboard = (await bodyOf<Envelope<DashboardDto>>(dashboardResponse)).data;
    expect(dashboard.truncated).toBe(true);
    expect(dashboard.goals[0]?.progress.truncated).toBe(true);

    const seriesResponse = await client.request(`/studies/series?${RANGE}`);
    const series = (
      await bodyOf<Envelope<{ truncated: boolean; points: { value: number | null }[] }>>(
        seriesResponse,
      )
    ).data;
    expect(series.truncated).toBe(true);
    // O corte mantém no máximo 10.000 amostras: cada dia do período é preenchido.
    expect(series.points).toHaveLength(30);
  });
});
