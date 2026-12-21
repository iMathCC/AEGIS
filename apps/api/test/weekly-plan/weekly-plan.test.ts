import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyCurrentSchema, executeSql, first, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
}
interface Plan {
  weekStart: string;
  weekEnd: string;
  plan: { id: string; version: number; intention: string | null } | null;
  items: Array<{ taskId: string; position: number; state: string; title: string }>;
  progress: { planned: number; completed: number; completionRate: number | null };
  capacity: { status: string; plannedMinutes: number };
  candidates: Array<{ taskId: string; reasons: string[] }>;
}

function shift(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('Plano semanal', () => {
  let client: Client;
  let seq = 0;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function task(overrides: Record<string, unknown> = {}): Promise<string> {
    seq += 1;
    const res = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': `wk-task-${seq}` },
      json: { title: `Tarefa ${seq}`, ...overrides },
    });
    expect(res.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(res)).data.id;
  }

  async function current(): Promise<Plan> {
    const res = await client.request('/weekly-plan');
    expect(res.status).toBe(200);
    return (await bodyOf<Envelope<Plan>>(res)).data;
  }

  function save(
    weekStart: string,
    taskIds: string[],
    key: string,
    ifMatch?: number,
    intention?: string,
  ) {
    return client.request('/weekly-plan', {
      method: 'PUT',
      headers: {
        'Idempotency-Key': key,
        ...(ifMatch === undefined ? {} : { 'If-Match': `"${ifMatch}"` }),
      },
      json: { weekStart, taskIds, ...(intention === undefined ? {} : { intention }) },
    });
  }

  it('sem plano devolve a semana corrente, candidatas ordenadas e limitações', async () => {
    const a = await task({ priority: 'low' });
    const b = await task({ priority: 'critical' });
    const week = await current();
    expect(week.plan).toBeNull();
    expect(week.items).toEqual([]);
    expect(week.progress.completionRate).toBeNull();
    expect(week.candidates.map((c) => c.taskId)).toEqual([b, a]);
    expect(week.candidates[0]?.reasons[0]).toContain('critical');
  });

  it('cria, replay idempotente, atualiza com If-Match e audita', async () => {
    const [a, b, c] = [await task(), await task(), await task()] as [string, string, string];
    const { weekStart } = await current();

    const created = await save(weekStart, [a, b], 'plan-1', undefined, 'Foco em saúde');
    expect(created.status).toBe(201);
    const plan = (await bodyOf<Envelope<Plan>>(created)).data;
    expect(plan.plan?.version).toBe(1);
    expect(plan.items.map((i) => i.taskId)).toEqual([a, b]);

    const replay = await save(weekStart, [a, b], 'plan-1', undefined, 'Foco em saúde');
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');

    const noMatch = await save(weekStart, [b, c], 'plan-2');
    expect(noMatch.status).toBe(409);
    const stale = await save(weekStart, [b, c], 'plan-3', 99);
    expect(stale.status).toBe(409);

    const updated = await save(weekStart, [c, b], 'plan-4', 1);
    expect(updated.status).toBe(200);
    const after = await current();
    expect(after.plan?.version).toBe(2);
    expect(after.items.map((i) => i.taskId)).toEqual([c, b]);
    expect(after.candidates.map((x) => x.taskId)).toContain(a);
    expect(after.candidates.map((x) => x.taskId)).not.toContain(c);

    const audits = await first<{ n: number }>(
      "SELECT count(*) AS n FROM audit_log WHERE entity_type = 'weekly_plan'",
    );
    expect(audits.n).toBe(2);
  });

  it('valida limites: 1–5, repetidas, inexistentes, segunda-feira, semana passada', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 6; i += 1) ids.push(await task());
    const { weekStart } = await current();
    expect((await save(weekStart, ids, 'v-6')).status).toBe(400);
    expect((await save(weekStart, [ids[0]!, ids[0]!], 'v-dup')).status).toBe(400);
    expect((await save(weekStart, ['nao-existe'], 'v-nf')).status).toBe(404);
    expect((await save(shift(weekStart, 1), [ids[0]!], 'v-day')).status).toBe(400);
    expect((await save('2020-01-06', [ids[0]!], 'v-past')).status).toBe(400);
    const empty = await client.request('/weekly-plan', {
      method: 'PUT',
      headers: { 'Idempotency-Key': 'v-empty' },
      json: { weekStart, taskIds: [] },
    });
    expect(empty.status).toBe(400);
    expect((await save(shift(weekStart, 7), [ids[0]!], 'v-next')).status).toBe(201);
  });

  it('progresso acompanha a execução e tarefa concluída permanece no plano', async () => {
    const a = await task({ estimateMinutes: 60 });
    const b = await task({ estimateMinutes: 120 });
    const { weekStart } = await current();
    await save(weekStart, [a, b], 'p-1');
    const done = await client.request(`/tasks/${a}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'complete-a', 'If-Match': '"1"' },
      json: { version: 1 },
    });
    expect(done.status).toBe(200);
    const week = await current();
    expect(week.progress).toMatchObject({ planned: 2, completed: 1, completionRate: 0.5 });
    expect(week.items.find((i) => i.taskId === a)?.state).toBe('completed');

    // Concluída continua permitida ao reeditar o plano; nova tarefa concluída não entraria.
    const resave = await save(weekStart, [a, b], 'p-2', 1, 'ajuste');
    expect(resave.status).toBe(200);
    const other = await task();
    await client.request(`/tasks/${other}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'complete-o', 'If-Match': '"1"' },
      json: { version: 1 },
    });
    expect((await save(weekStart, [a, other], 'p-3', 2)).status).toBe(400);
  });

  it('exige sessão e rejeita query inválida', async () => {
    const anonymous = await newClient('203.0.113.55');
    expect((await anonymous.request('/weekly-plan')).status).toBe(401);
    expect((await client.request('/weekly-plan?weekStart=2026-12-22')).status).toBe(400);
    expect((await client.request('/weekly-plan?weekStart=abc')).status).toBe(400);
  });
});
