import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string };
}

async function dataOf<T>(response: Response): Promise<T> {
  expect(response.status).toBeLessThan(300);
  return (await bodyOf<Envelope<T>>(response)).data;
}

describe('Integração Planning/Life com Goals, Tasks, Projects e Execution', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  it('planejamento e vida refletem objetivos, projetos, tarefas e execução sem duplicação', async () => {
    // Goal (fonte real)
    const goal = await dataOf<{ id: string; title: string }>(
      await client.request('/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-goal-1' },
        json: {
          areaKey: 'career',
          title: 'Objetivo integrado de planejamento',
          status: 'active',
          priority: 4,
          targetDate: '2026-12-31',
        },
      }),
    );
    expect(goal.id).toBeTruthy();

    // Project vinculado ao goal
    const project = await dataOf<{ id: string; version: number }>(
      await client.request('/projects', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-project-1' },
        json: {
          title: 'Projeto integrado',
          status: 'active',
          goalIds: [goal.id],
          milestones: [{ title: 'Marco inicial', position: 0 }],
        },
      }),
    );

    // Task vinculada ao project + goal
    const task = await dataOf<{ id: string; version: number }>(
      await client.request('/tasks', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-task-1' },
        json: {
          title: 'Tarefa integrada',
          projectId: project.id,
          goalId: goal.id,
          status: 'todo',
          estimateMinutes: 90,
          dueDate: '2026-11-30',
        },
      }),
    );

    // Planning: vincula área/objetivo estratégico e registra capacidade
    const area = await dataOf<{ areaId: string }>(
      await client.request('/planning/areas', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-area-1' },
        json: { areaId: '01a1fb52-074d-7043-a390-7ce33d475268', importance: 5 },
      }),
    );
    expect(area.areaId).toBeTruthy();

    const strategicGoal = await dataOf<{ goalId: string; title: string }>(
      await client.request('/planning/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-strategic-goal-1' },
        json: { goalId: goal.id, importance: 5, horizon: 'medium' },
      }),
    );
    expect(strategicGoal).toMatchObject({
      goalId: goal.id,
      title: 'Objetivo integrado de planejamento',
    });

    await dataOf(
      await client.request('/planning/capacity/profile', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-capacity-1' },
        json: {
          weeklyMinutes: 600,
          contingencyPercent: 20,
          allocations: [{ areaId: '01a1fb52-074d-7043-a390-7ce33d475268', percent: 100 }],
          preferences: [],
          unavailability: [],
        },
      }),
    );

    // Planning lê contexto real de goals/tasks/projects
    const prioritization = await dataOf<{
      items: Array<{ id: string; kind: string; title: string }>;
      capacity: { availableMinutes: number };
    }>(await client.request('/planning/prioritization?weekStart=2026-11-23&asOf=2026-11-24'));
    expect(prioritization.items.some((item) => item.kind === 'goal' && item.id === goal.id)).toBe(
      true,
    );
    expect(
      prioritization.items.some((item) => item.kind === 'project' && item.id === project.id),
    ).toBe(true);
    expect(prioritization.capacity.availableMinutes).toBeGreaterThan(0);

    const planningDashboard = await dataOf<{
      prioritization: { items: Array<{ id: string; kind: string }> } | null;
      capacity: { weekStart: string } | null;
      vision: unknown;
    }>(await client.request('/planning/dashboard'));
    expect(planningDashboard.prioritization).not.toBeNull();
    expect(
      planningDashboard.prioritization?.items.some(
        (item) => item.kind === 'goal' && item.id === goal.id,
      ),
    ).toBe(true);

    // Execution reflete o estado real antes da conclusão
    const before = await dataOf<{
      projects: Array<{ id: string; progress: { percent: number | null } }>;
      signals: { executableTasks: number; completedTasksToday: number };
    }>(await client.request('/execution/dashboard?date=2026-11-24'));
    const projectBefore = before.projects.find((p) => p.id === project.id);
    expect(projectBefore).toBeTruthy();
    expect(projectBefore?.progress.percent).toBe(0);

    // Conclui tarefa (execução real) e confirma reflexo sem duplicação
    const completed = await dataOf<{ id: string; status: string; version: number }>(
      await client.request(`/tasks/${task.id}/complete`, {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-complete-1', 'If-Match': `"${task.version}"` },
        json: { version: task.version },
      }),
    );
    expect(completed.status).toBe('completed');

    const after = await dataOf<{
      projects: Array<{ id: string; progress: { percent: number | null } }>;
      signals: { executableTasks: number; completedTasksToday: number };
    }>(await client.request('/execution/dashboard?date=2026-11-24'));
    const projectAfter = after.projects.find((p) => p.id === project.id);
    expect(projectAfter).toBeTruthy();
    expect(projectAfter?.progress.percent).toBe(100);
    expect(after.signals.executableTasks).toBe(before.signals.executableTasks - 1);

    // Life: registro real e integração não inventa dados ausentes
    const account = await dataOf<{ id: string; name: string }>(
      await client.request('/life/finance/accounts', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-finance-account-1' },
        json: { name: 'Conta planejamento', type: 'checking', currency: 'BRL' },
      }),
    );
    expect(account.name).toBe('Conta planejamento');

    const tx = await dataOf<{ id: string; kind: string }>(
      await client.request('/life/finance/transactions', {
        method: 'POST',
        headers: { 'Idempotency-Key': 'pli-finance-tx-1' },
        json: {
          accountId: account.id,
          kind: 'income',
          amountCents: 250000,
          date: '2026-11-24',
          description: 'Receita teste planejamento',
        },
      }),
    );
    expect(tx.kind).toBe('income');

    const lifeDashboard = await dataOf<{
      domains: Array<{ domain: string; available: boolean; recordCount: number }>;
      integration: { sources: string[]; limitations: string[]; observationCount: number };
    }>(await client.request('/life/dashboard?from=2026-11-01&to=2026-11-30'));
    expect(lifeDashboard.domains.find((d) => d.domain === 'finance_accounts')?.available).toBe(
      true,
    );
    expect(
      lifeDashboard.domains.find((d) => d.domain === 'finance_accounts')?.recordCount ?? 0,
    ).toBeGreaterThan(0);
    expect(lifeDashboard.integration.sources).toContain('finance');
    expect(lifeDashboard.integration.observationCount).toBeGreaterThan(0);

    const integration = await dataOf<{
      sources: string[];
      relations: Array<{ id: string }>;
      limitations: string[];
      algorithmVersion: string;
    }>(await client.request('/life/integration?from=2026-11-01&to=2026-11-30'));
    expect(integration.sources).toContain('finance');
    expect(integration.relations.length).toBeGreaterThan(0);
    expect(integration.limitations.length).toBeGreaterThan(0);
    expect(integration.algorithmVersion).toBe('life-integration-v1');
  });

  it('exige autenticação para planning e life', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request('/planning/dashboard')).status).toBe(401);
    expect((await anonymous.request('/life/dashboard')).status).toBe(401);
    expect((await anonymous.request('/life/integration')).status).toBe(401);
  });
});
