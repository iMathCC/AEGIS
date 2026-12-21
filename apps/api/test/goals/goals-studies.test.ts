import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
}

interface GoalDto {
  id: string;
  title: string;
  progress: { percent: number | null; basis: string; algorithmVersion: string | null };
  studyLink: {
    linked: boolean;
    minutes: number;
    sessionCount: number;
    lastActivityDate: string | null;
    targetMinutes: number | null;
  };
}

describe('integração real entre Objetivos e Estudos', () => {
  let client: Client;
  let base: string;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
    const dashboard = await bodyOf<Envelope<{ date: string }>>(
      await client.request('/goals/dashboard'),
    );
    base = dashboard.data.date;
  });

  async function createStudyGoal(key: string, targetMinutes: number): Promise<string> {
    const response = await client.request('/studies/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: {
        title: `Meta de estudo ${key}`,
        startDate: base,
        targetDate: base,
        targetMinutes,
      },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data.id;
  }

  async function createSession(key: string, durationMinutes: number): Promise<void> {
    const response = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: {
        topic: `Sessão ${key}`,
        startedAt: `${base}T12:00:00.000Z`,
        timezone: 'UTC',
        durationMinutes,
      },
    });
    expect(response.status).toBe(201);
  }

  it('usa apenas observações reais, sem duplicar contagens no painel', async () => {
    const first = await createStudyGoal('estudo-1', 100);
    const second = await createStudyGoal('estudo-2', 100);
    await createSession('sessao-1', 30);
    await createSession('sessao-2', 20);

    const list = await bodyOf<Envelope<GoalDto[]>>(await client.request('/goals'));
    expect(list.data).toHaveLength(2);
    for (const goal of list.data) {
      expect(goal.studyLink).toMatchObject({
        linked: true,
        minutes: 50,
        sessionCount: 2,
        lastActivityDate: base,
        targetMinutes: 100,
      });
      expect(goal.progress).toMatchObject({
        percent: 50,
        basis: 'metrics',
        algorithmVersion: expect.stringMatching(/^goal-minutes-progress-v/),
      });
    }
    expect(new Set(list.data.map((goal) => goal.id))).toEqual(new Set([first, second]));

    const dashboard = await bodyOf<
      Envelope<{
        studies: {
          linkedGoals: number;
          totalMinutes: number;
          sessionCount: number;
          goalsWithoutRecentActivity: number;
          truncated: boolean;
        };
      }>
    >(await client.request('/goals/dashboard'));
    expect(dashboard.data.studies).toEqual({
      linkedGoals: 2,
      totalMinutes: 50,
      sessionCount: 2,
      goalsWithoutRecentActivity: 0,
      truncated: false,
    });

    const observations = await all<{ id: string }>('SELECT id FROM metric_observations');
    expect(observations).toHaveLength(2);
  });

  it('mantém vínculo ausente como null e não transforma falta de dados em zero', async () => {
    const response = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'sem-vinculo' },
      json: { areaKey: 'life', title: 'Objetivo pessoal', status: 'active' },
    });
    const goal = (await bodyOf<Envelope<GoalDto>>(response)).data;
    expect(goal.studyLink).toMatchObject({ linked: false, minutes: 0, sessionCount: 0 });
    expect(goal.studyLink.lastActivityDate).toBeNull();
    expect(goal.studyLink.targetMinutes).toBeNull();
    expect(goal.progress.percent).toBeNull();
  });
});
