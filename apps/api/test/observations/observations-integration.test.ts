import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean };
}

interface Observation {
  id: string;
  areaId: string | null;
  kind: string;
  title: string;
  content: string | null;
  observedAt: string;
  localDate: string;
  timezone: string;
  valueNum: number | null;
  unit: string | null;
  sourceId: string;
  confidence: number | null;
  relatedGoalId: string | null;
  relatedProjectId: string | null;
  relatedTaskId: string | null;
  relatedStudySessionId: string | null;
  relatedCourseId: string | null;
  status: string;
  supersededBy: string | null;
  correctsId: string | null;
  version: number;
}

const CAREER_AREA_ID = '01a1fb52-074d-7043-a390-7ce33d475268';
const OBSERVED_AT = '2026-11-24T02:30:00.000Z';
// 2026-11-24T02:30Z em America/Sao_Paulo (UTC-3) ainda é 2026-11-23.
const LOCAL_DATE = '2026-11-23';
const TIMEZONE = 'America/Sao_Paulo';

function requestJson(client: Client, path: string, key: string, json: unknown, extra = {}) {
  return client.request(path, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
    json,
    ...extra,
  });
}

async function dataOf<T>(response: Response): Promise<T> {
  expect(response.status).toBeLessThan(300);
  return (await bodyOf<Envelope<T>>(response)).data;
}

interface Fixtures {
  goalId: string;
  projectId: string;
  taskId: string;
  courseId: string;
  sessionId: string;
}

describe('Integração de Observations com Life, Goals, Projects, Tasks e Studies', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createFixtures(): Promise<Fixtures> {
    const goal = await dataOf<{ id: string }>(
      await requestJson(client, '/goals', 'obs-int-goal', {
        areaKey: 'career',
        title: 'Meta de carreira observável',
        status: 'active',
        priority: 3,
      }),
    );
    const project = await dataOf<{ id: string }>(
      await requestJson(client, '/projects', 'obs-int-project', {
        title: 'Projeto observável',
        status: 'active',
        goalIds: [goal.id],
        milestones: [{ title: 'Marco observável', position: 0 }],
      }),
    );
    const task = await dataOf<{ id: string }>(
      await requestJson(client, '/tasks', 'obs-int-task', {
        title: 'Tarefa observável',
        projectId: project.id,
        goalId: goal.id,
        status: 'todo',
        estimateMinutes: 60,
      }),
    );
    const course = await dataOf<{ id: string }>(
      await requestJson(client, '/studies/courses', 'obs-int-course', {
        title: 'Curso observável',
        provider: 'Instituição local',
        status: 'active',
      }),
    );
    const session = await dataOf<{ id: string }>(
      await requestJson(client, '/studies/sessions', 'obs-int-session', {
        courseId: course.id,
        topic: 'Sessão observável',
        startedAt: '2026-11-21T02:30:00.000Z',
        timezone: TIMEZONE,
        durationMinutes: 45,
      }),
    );
    return {
      goalId: goal.id,
      projectId: project.id,
      taskId: task.id,
      courseId: course.id,
      sessionId: session.id,
    };
  }

  async function createLinkedObservation(fixtures: Fixtures, key: string): Promise<Observation> {
    const response = await requestJson(client, '/observations', key, {
      areaId: CAREER_AREA_ID,
      kind: 'observed_result',
      title: 'Resultado observado com vínculos',
      content: 'Registro real vinculado às demais áreas.',
      observedAt: OBSERVED_AT,
      timezone: TIMEZONE,
      valueNum: 42,
      unit: 'min',
      evidence: [{ type: 'note', id: 'note-1', label: 'registro local' }],
      relatedGoalId: fixtures.goalId,
      relatedProjectId: fixtures.projectId,
      relatedTaskId: fixtures.taskId,
      relatedCourseId: fixtures.courseId,
      relatedStudySessionId: fixtures.sessionId,
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<Observation>>(response)).data;
  }

  it('preserva origem, data local e vínculos consultáveis por meta, projeto, tarefa, estudo e área', async () => {
    const fixtures = await createFixtures();
    const obs = await createLinkedObservation(fixtures, 'obs-int-create');

    expect(obs).toMatchObject({
      areaId: CAREER_AREA_ID,
      kind: 'observed_result',
      observedAt: OBSERVED_AT,
      localDate: LOCAL_DATE,
      timezone: TIMEZONE,
      sourceId: 'src_manual',
      status: 'active',
      version: 1,
      relatedGoalId: fixtures.goalId,
      relatedProjectId: fixtures.projectId,
      relatedTaskId: fixtures.taskId,
      relatedCourseId: fixtures.courseId,
      relatedStudySessionId: fixtures.sessionId,
    });

    for (const [query, value] of [
      ['relatedGoalId', fixtures.goalId],
      ['relatedProjectId', fixtures.projectId],
      ['relatedTaskId', fixtures.taskId],
      ['relatedStudySessionId', fixtures.sessionId],
      ['areaId', CAREER_AREA_ID],
    ] as const) {
      const list = await dataOf<Observation[]>(
        await client.request(`/observations?${query}=${encodeURIComponent(value)}`),
      );
      expect(list.some((item) => item.id === obs.id)).toBe(true);
    }

    const byDate = await dataOf<Observation[]>(
      await client.request(`/observations?from=${LOCAL_DATE}&to=${LOCAL_DATE}`),
    );
    expect(byDate.some((item) => item.id === obs.id)).toBe(true);

    const summary = await dataOf<{
      totalObservations: number;
      byArea: Array<{
        areaId: string | null;
        areaKey: string | null;
        areaName: string | null;
        observationCount: number;
        kinds: Record<string, number>;
      }>;
      byKind: Record<string, number>;
      coverage: {
        daysInRange: number;
        daysWithObservations: number;
        coveragePercent: number | null;
        missingDays: number;
      };
      limitations: string[];
      algorithmVersion: string;
    }>(await client.request(`/observations/summary?from=${LOCAL_DATE}&to=2026-11-24`));

    expect(summary.totalObservations).toBe(1);
    expect(summary.byKind).toEqual({ observed_result: 1 });
    expect(summary.byArea).toEqual([
      {
        areaId: CAREER_AREA_ID,
        areaKey: 'career',
        areaName: 'Carreira',
        observationCount: 1,
        kinds: { observed_result: 1 },
      },
    ]);
    expect(summary.coverage).toEqual({
      daysInRange: 2,
      daysWithObservations: 1,
      coveragePercent: 50,
      missingDays: 1,
    });
    expect(summary.limitations.some((item) => /cobertura parcial/i.test(item))).toBe(true);
    expect(summary.algorithmVersion).toBe('personal-observation-summary-v1');
  });

  it('corrige preservando histórico, vínculos e origem sem duplicar indicadores', async () => {
    const fixtures = await createFixtures();
    const original = await createLinkedObservation(fixtures, 'obs-int-hist');

    const correctionResponse = await client.request(`/observations/${original.id}/correct`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': 'obs-int-correct',
        'If-Match': `"${original.version}"`,
      },
      json: {
        kind: 'confirmed_result',
        title: 'Resultado corrigido',
        content: 'Correção mantendo o contexto.',
        valueNum: 45,
      },
    });
    expect(correctionResponse.status).toBe(200);
    const replacement = (await bodyOf<Envelope<Observation>>(correctionResponse)).data;

    expect(replacement.id).not.toBe(original.id);
    expect(replacement).toMatchObject({
      correctsId: original.id,
      status: 'active',
      version: 1,
      kind: 'confirmed_result',
      title: 'Resultado corrigido',
      sourceId: 'src_manual',
      observedAt: OBSERVED_AT,
      localDate: LOCAL_DATE,
      timezone: TIMEZONE,
      areaId: CAREER_AREA_ID,
      relatedGoalId: fixtures.goalId,
      relatedProjectId: fixtures.projectId,
      relatedTaskId: fixtures.taskId,
      relatedStudySessionId: fixtures.sessionId,
    });

    const old = await dataOf<Observation>(await client.request(`/observations/${original.id}`));
    expect(old.status).toBe('superseded');
    expect(old.supersededBy).toBe(replacement.id);

    const active = await dataOf<Observation[]>(
      await client.request(
        `/observations?status=active&relatedGoalId=${encodeURIComponent(fixtures.goalId)}`,
      ),
    );
    expect(active.map((item) => item.id)).toEqual([replacement.id]);

    const superseded = await dataOf<Observation[]>(
      await client.request(
        `/observations?status=superseded&relatedGoalId=${encodeURIComponent(fixtures.goalId)}`,
      ),
    );
    expect(superseded.map((item) => item.id)).toEqual([original.id]);

    const summary = await dataOf<{
      totalObservations: number;
      byKind: Record<string, number>;
    }>(await client.request(`/observations/summary?from=${LOCAL_DATE}&to=${LOCAL_DATE}`));
    // A versão supersedida continua no histórico, mas não é recontada nos indicadores ativos.
    expect(summary.totalObservations).toBe(1);
    expect(summary.byKind).toEqual({ confirmed_result: 1 });
  });

  it('diferencia ausência de observação de zero e valida entrada, período e sessão', async () => {
    const empty = await dataOf<{
      totalObservations: number;
      byArea: unknown[];
      byKind: Record<string, number>;
      coverage: {
        daysInRange: number;
        daysWithObservations: number;
        coveragePercent: number | null;
        missingDays: number;
      };
      limitations: string[];
    }>(
      await client.request(
        `/observations/summary?from=2026-12-01&to=2026-12-03&areaId=${encodeURIComponent(CAREER_AREA_ID)}`,
      ),
    );
    expect(empty.totalObservations).toBe(0);
    expect(empty.byArea).toEqual([]);
    expect(empty.byKind).toEqual({});
    expect(empty.coverage).toEqual({
      daysInRange: 3,
      daysWithObservations: 0,
      coveragePercent: 0,
      missingDays: 3,
    });
    expect(empty.limitations[0]).toMatch(/Sem observações/i);

    expect(
      (await client.request('/observations/summary?from=2026-12-03&to=2026-12-01')).status,
    ).toBe(400);
    expect((await client.request('/observations?from=2026-12-03&to=2026-12-01')).status).toBe(400);

    const base = {
      kind: 'executed',
      title: 'Observação válida',
      observedAt: OBSERVED_AT,
      timezone: TIMEZONE,
    };
    expect(
      (await requestJson(client, '/observations', 'obs-int-extra', { ...base, extra: true }))
        .status,
    ).toBe(400);
    expect(
      (
        await requestJson(client, '/observations', 'obs-int-kind', {
          ...base,
          kind: 'intention',
          observedAt: 'not-a-date',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await requestJson(client, '/observations', 'obs-int-tz', {
          ...base,
          timezone: 'Invalid/Zone',
        })
      ).status,
    ).toBe(400);

    const anonymous = await newClient();
    expect((await anonymous.request('/observations')).status).toBe(401);
    expect(
      (await anonymous.request('/observations/summary?from=2026-12-01&to=2026-12-03')).status,
    ).toBe(401);
    expect(
      (
        await anonymous.request('/observations', {
          method: 'POST',
          json: base,
          headers: { 'Idempotency-Key': 'obs-int-anon' },
        })
      ).status,
    ).toBe(401);

    expect(
      (await requestJson(client, '/observations', 'obs-int-nocsrf', base, { skipCsrf: true }))
        .status,
    ).toBe(403);
  });
});
