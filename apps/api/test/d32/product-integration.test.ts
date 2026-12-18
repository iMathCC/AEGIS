import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { applyAdaptationSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, performSetup, type Client } from '../auth/helpers';

let idem = 0;
function idemKey(prefix: string): string {
  idem += 1;
  return `${prefix}-${idem}`;
}

function today(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function expectOk<T>(response: Response): Promise<T> {
  const body = await bodyOf<{ data: T }>(response);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`HTTP ${response.status}: ${JSON.stringify(body)}`);
  }
  return body.data;
}

let client: Client;

async function setup(): Promise<void> {
  await resetDatabase();
  await applyAdaptationSchema();
  await executeSql(seedSql);
  client = (await performSetup()).client;
}

describe('D32 - Integração de produto entre domínios', () => {
  beforeEach(async () => {
    await setup();
  }, 30_000);

  it('objetivo -> projeto -> tarefa refletem no painel integrado e execução', async () => {
    const goal = await expectOk<{ id: string; version: number }>(
      await client.request('/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('goal') },
        json: {
          areaKey: 'health',
          title: 'D32 Goal',
          description: 'meta integrada',
          horizon: 'short',
          status: 'active',
          priority: 3,
          targetDate: today(),
        },
      }),
    );

    const project = await expectOk<{ id: string; version: number }>(
      await client.request('/projects', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('project') },
        json: {
          title: 'D32 Project',
          description: 'projeto integrado',
          status: 'active',
          priority: 'high',
          targetDate: today(),
          goalIds: [goal.id],
        },
      }),
    );

    const task = await expectOk<{ id: string; version: number }>(
      await client.request('/tasks', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('task') },
        json: {
          title: 'D32 Task',
          description: 'tarefa integrada',
          projectId: project.id,
          goalId: goal.id,
          status: 'todo',
          priority: 'high',
          dueDate: today(),
          estimateMinutes: 30,
        },
      }),
    );

    const projectDetail = await expectOk<{ goalIds: string[] }>(
      await client.request(`/projects/${project.id}`),
    );
    expect(projectDetail.goalIds).toContain(goal.id);

    const taskDetail = await expectOk<{ projectId: string | null; goalId: string | null }>(
      await client.request(`/tasks/${task.id}`),
    );
    expect(taskDetail.projectId).toBe(project.id);
    expect(taskDetail.goalId).toBe(goal.id);

    const life = await expectOk<{
      facts: { goalsActive: number; projectsActive: number; tasksOpen: number };
      areas: Array<{ area: string; status: string }>;
      limitations: string[];
    }>(await client.request('/intelligence/life-dashboard'));
    expect(life.facts.goalsActive).toBeGreaterThanOrEqual(1);
    expect(life.facts.projectsActive).toBeGreaterThanOrEqual(1);
    expect(life.facts.tasksOpen).toBeGreaterThanOrEqual(1);
    expect(life.limitations.join(' ')).toContain('causalidade');

    const execution = await expectOk<{ signals: { activeProjects: number } }>(
      await client.request(`/execution/dashboard?date=${today()}`),
    );
    expect(execution.signals.activeProjects).toBeGreaterThanOrEqual(1);
  });

  it('conclusão de tarefa e sessões de estudo refletem em indicadores', async () => {
    const course = await expectOk<{ id: string }>(
      await client.request('/studies/courses', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('course') },
        json: {
          title: 'D32 Course',
          provider: 'D32',
          status: 'active',
          startDate: daysAgo(10),
          targetEndDate: today(),
          plannedMinutes: 300,
        },
      }),
    );

    await expectOk(
      await client.request('/studies/sessions', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('session') },
        json: {
          courseId: course.id,
          topic: 'D32 Study 1',
          startedAt: `${daysAgo(2)}T10:00:00.000Z`,
          timezone: 'America/Sao_Paulo',
          durationMinutes: 45,
          notes: 'sessão 1',
        },
      }),
    );

    const goal = await expectOk<{ id: string }>(
      await client.request('/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('goal') },
        json: {
          areaKey: 'studies',
          title: 'D32 Study Goal',
          horizon: 'short',
          status: 'active',
          priority: 3,
          targetDate: today(),
        },
      }),
    );
    const task = await expectOk<{ id: string; version: number }>(
      await client.request('/tasks', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('task') },
        json: {
          title: 'D32 Task Complete',
          goalId: goal.id,
          status: 'todo',
          priority: 'medium',
          dueDate: today(),
        },
      }),
    );

    const complete = await client.request(`/tasks/${task.id}/complete`, {
      method: 'POST',
      json: { version: task.version },
      headers: { 'Idempotency-Key': idemKey('complete'), 'If-Match': String(task.version) },
    });
    expect([200, 201]).toContain(complete.status);

    const utcToday = new Date().toISOString().slice(0, 10);
    const life = await expectOk<{
      facts: { studyMinutes: number; studySessions: number; tasksCompleted: number };
    }>(await client.request(`/intelligence/life-dashboard?from=${daysAgo(7)}&to=${utcToday}`));
    expect(life.facts.studyMinutes).toBeGreaterThanOrEqual(45);
    expect(life.facts.studySessions).toBeGreaterThanOrEqual(1);
    expect(life.facts.tasksCompleted).toBeGreaterThanOrEqual(1);
  });

  it('recomendações/alertas expõem evidência rastreável e dados ausentes não viram zero enganoso', async () => {
    const life = await expectOk<{
      nextAction: {
        title: string;
        why: string;
        explanation: { dataUsed: string[]; missing: string[] };
      };
      recommendations: Array<{
        title: string;
        reason: string;
        sources: string[];
        explanation: unknown;
      }>;
      areas: Array<{
        status: string;
        observations: number;
        coverage: number | null;
        missing: string[];
      }>;
      sufficiency: Record<string, { status: string; observations: number; missing: string[] }>;
    }>(await client.request('/intelligence/life-dashboard'));

    expect(life.nextAction.title.length).toBeGreaterThan(0);
    expect(Array.isArray(life.nextAction.explanation.dataUsed)).toBe(true);
    expect(Array.isArray(life.nextAction.explanation.missing)).toBe(true);

    for (const rec of life.recommendations) {
      expect(rec.title.length).toBeGreaterThan(0);
      expect(rec.reason.length).toBeGreaterThan(0);
      expect(Array.isArray(rec.sources)).toBe(true);
      expect(rec.explanation).toBeTruthy();
    }

    // Com ambiente recém-semeado/sem observações em várias áreas, deve haver insuficiência explícita.
    const insufficient = life.areas.filter((a) => a.status === 'insufficient_data');
    expect(insufficient.length).toBeGreaterThan(0);
    for (const area of insufficient) {
      expect(area.observations).toBeGreaterThanOrEqual(0);
      // ausência não deve ser mascarada como alta cobertura
      expect(area.coverage === null || area.coverage < 1).toBe(true);
    }
    expect(Object.keys(life.sufficiency).length).toBeGreaterThan(0);
  });

  it('dashboard integrado responde após reload lógico (consultas repetidas consistentes)', async () => {
    await expectOk(
      await client.request('/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('goal') },
        json: {
          areaKey: 'health',
          title: 'Reload Goal',
          horizon: 'short',
          status: 'active',
          priority: 2,
          targetDate: today(),
        },
      }),
    );
    const a = await expectOk<{ facts: { goalsActive: number } }>(
      await client.request('/intelligence/life-dashboard'),
    );
    const b = await expectOk<{ facts: { goalsActive: number } }>(
      await client.request('/intelligence/life-dashboard'),
    );
    expect(b.facts.goalsActive).toBe(a.facts.goalsActive);
  });

  it('inteligência cross-domain consome dados, não afirma causalidade e expõe evidência', async () => {
    const goal = await expectOk<{ id: string }>(
      await client.request('/goals', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('goal') },
        json: {
          areaKey: 'studies',
          title: 'Cross Goal',
          horizon: 'short',
          status: 'active',
          priority: 4,
          targetDate: today(),
        },
      }),
    );
    await expectOk(
      await client.request('/tasks', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey('task') },
        json: {
          title: 'Cross Task',
          goalId: goal.id,
          status: 'todo',
          priority: 'high',
          dueDate: today(),
        },
      }),
    );

    const cross = await expectOk<
      Array<{
        relation: string;
        descriptive: string;
        causality: string;
        explanation: { limitations: string[]; dataUsed: string[] };
      }>
    >(await client.request('/intelligence/cross-domain'));
    expect(Array.isArray(cross)).toBe(true);
    for (const item of cross) {
      expect(item.relation).toBeTruthy();
      expect(item.descriptive).toBeTruthy();
      expect(item.causality).toBe('not_claimed');
      expect(Array.isArray(item.explanation.limitations)).toBe(true);
    }

    const alerts = await expectOk<
      Array<{ explanation: { dataUsed: string[]; limitations: string[] }; sources: string[] }>
    >(await client.request('/intelligence/alerts'));
    for (const alert of alerts) {
      expect(Array.isArray(alert.sources)).toBe(true);
      expect(Array.isArray(alert.explanation.dataUsed)).toBe(true);
    }
  });

  it('atualização idempotente não duplica criação', async () => {
    const key = idemKey('idem-goal');
    const body = {
      areaKey: 'health',
      title: 'Idem Goal',
      horizon: 'short',
      status: 'active',
      priority: 2,
      targetDate: today(),
    };
    const first = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: body,
    });
    const second = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      json: body,
    });
    expect(first.status).toBe(201);
    expect([200, 201]).toContain(second.status);
    const firstBody = await bodyOf<{ data: { id: string } }>(first);
    const secondBody = await bodyOf<{ data: { id: string } }>(second);
    expect(secondBody.data.id).toBe(firstBody.data.id);
  });
});
