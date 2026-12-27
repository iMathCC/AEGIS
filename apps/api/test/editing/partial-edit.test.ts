import { beforeEach, describe, expect, it } from 'vitest';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };
let send: Send;
beforeEach(async () => {
  send = (await freshApi()).send;
});

const FULL = {
  goals: {
    areaKey: 'career',
    title: 'Meta',
    description: 'Texto',
    horizon: 'long',
    priority: 2,
    startDate: '2026-01-10',
    targetDate: '2026-06-10',
    successCriteria: 'Critério',
    progressMode: 'manual',
  },
  projects: {
    title: 'Projeto',
    description: 'Texto',
    priority: 'high',
    startDate: '2026-01-10',
    targetDate: '2026-06-10',
  },
  tasks: { title: 'Tarefa', description: 'Texto', dueDate: '2026-06-10', estimateMinutes: 45 },
};

async function create(kind: keyof typeof FULL, title = FULL[kind].title): Promise<Row> {
  const created = await send<Row>('POST', `/${kind}`, { json: { ...FULL[kind], title } });
  expect(created.status).toBe(201);
  return created.data;
}
/** Metas recebem a versão só no cabeçalho; projetos e tarefas, também no corpo. */
const edit = (kind: keyof typeof FULL, row: Row, change: object) =>
  send<Row>('PATCH', `/${kind}/${row.id}`, {
    version: row.version,
    json: kind === 'goals' ? change : { ...change, version: row.version },
  });
const stored = async (kind: string, id: string) => {
  const { data } = await send<Record<string, Row> & Row>('GET', `/${kind}/${id}`);
  return data['goal'] ?? data;
};

describe.each([
  ['goals', ['description', 'startDate', 'targetDate', 'successCriteria']],
  ['projects', ['description', 'startDate', 'targetDate']],
  ['tasks', ['description', 'dueDate', 'estimateMinutes']],
] as const)('editar %s', (kind, optional) => {
  it('mudar só o título preserva todo o resto', async () => {
    const row = await create(kind);
    const edited = await edit(kind, row, { title: 'Novo título' });
    expect(edited.status).toBe(200);
    const after = await stored(kind, row.id);
    expect(after['title']).toBe('Novo título');
    expect(after.version).toBe(row.version + 1);
    for (const field of optional) expect(after[field], field).toEqual(row[field]);
  });

  it('mudar o resto preserva o título, e null limpa o campo', async () => {
    const row = await create(kind);
    const cleared = Object.fromEntries(optional.map((field) => [field, null]));
    expect((await edit(kind, row, cleared)).status).toBe(200);
    const after = await stored(kind, row.id);
    expect(after['title']).toBe(row['title']);
    for (const field of optional) expect(after[field], field).toBeNull();
  });
});

it.each(['goals', 'projects'] as const)(
  '%s: a data nova é conferida contra a que já estava gravada',
  async (kind) => {
    const row = await create(kind);
    const late = await edit(kind, row, { startDate: '2026-07-01' });
    expect(late.status).toBeGreaterThanOrEqual(400);
    expect(late.status).toBeLessThan(500);
    const early = await edit(kind, row, { targetDate: '2026-01-01' });
    expect(early.status).toBeGreaterThanOrEqual(400);
    expect(await stored(kind, row.id)).toMatchObject({
      startDate: '2026-01-10',
      targetDate: '2026-06-10',
      version: row.version,
    });
  },
);

describe('vínculos', () => {
  it('meta não vira a própria mãe nem aponta para meta inexistente; o vínculo pode ser desfeito', async () => {
    const parent = await create('goals');
    const child = await create('goals', 'Filha');
    expect((await edit('goals', child, { parentGoalId: child.id })).status).toBeGreaterThanOrEqual(
      400,
    );
    expect((await edit('goals', child, { parentGoalId: 'nao-existe' })).status).toBe(404);
    const linked = await edit('goals', child, { parentGoalId: parent.id });
    expect(linked.data['parentGoalId']).toBe(parent.id);
    const undone = await edit('goals', linked.data, { parentGoalId: null });
    expect(undone.data['parentGoalId']).toBeNull();
  });

  it('tarefa troca e desfaz a meta; meta inexistente é recusada', async () => {
    const goal = await create('goals');
    const task = await create('tasks');
    const linked = await edit('tasks', task, { goalId: goal.id });
    expect(linked.data['goalId']).toBe(goal.id);
    const unknown = await edit('tasks', linked.data, {
      goalId: '0193a4d0-0000-7000-8000-0000000000ff',
    });
    expect(unknown.status).toBe(404);
    expect((await edit('tasks', linked.data, { goalId: null })).data['goalId']).toBeNull();
  });

  it('marco exige projeto, e tarefa cancelada não pode ser concluída', async () => {
    const task = await create('tasks');
    const orphan = await edit('tasks', task, {
      milestoneId: '0193a4d0-0000-7000-8000-0000000000ff',
    });
    expect(orphan.status).toBeGreaterThanOrEqual(400);
    const cancelled = await edit('tasks', task, { status: 'cancelled' });
    const done = await send('POST', `/tasks/${task.id}/complete`, {
      version: cancelled.data.version,
      json: { version: cancelled.data.version },
    });
    expect(done.status).toBe(409);
  });
});

describe('situação concluída', () => {
  it.each(['projects', 'tasks'] as const)(
    '%s: a data de conclusão entra e sai com o status',
    async (kind) => {
      const row = await create(kind);
      const done = await edit(kind, row, { status: 'completed' });
      const completedAt = done.data['completedAt'];
      expect(completedAt).toEqual(expect.any(String));
      const renamed = await edit(kind, done.data, { title: 'Outro', status: 'completed' });
      expect(renamed.data['completedAt']).toBe(completedAt);
      const reopened = await edit(kind, renamed.data, {
        status: kind === 'tasks' ? 'todo' : 'active',
      });
      expect(reopened.data['completedAt']).toBeNull();
    },
  );
});

describe('marcos', () => {
  it.each(['goals', 'projects'] as const)(
    '%s: criar concluído, editar em partes e limpar o prazo',
    async (kind) => {
      const owner = await create(kind);
      const body = { title: 'Marco', dueDate: '2026-03-01', status: 'completed' };
      const base = `/${kind}/${owner.id}/milestones`;
      const created = await send<Row>('POST', base, {
        ...(kind === 'goals' ? {} : { version: owner.version }),
        json:
          kind === 'goals' ? { ...body, description: 'D' } : { ...body, version: owner.version },
      });
      expect(created.status).toBe(201);
      expect(created.data['completedAt']).toEqual(expect.any(String));
      const patch = (row: Row, change: object) =>
        send<Row>('PATCH', `${base}/${row.id}`, {
          version: row.version,
          json: kind === 'goals' ? change : { ...change, version: row.version },
        });
      const renamed = await patch(created.data, { title: 'Outro' });
      expect(renamed.data).toMatchObject({
        title: 'Outro',
        dueDate: '2026-03-01',
        status: 'completed',
      });
      const cleared = await patch(renamed.data, { dueDate: null, status: 'pending' });
      expect(cleared.data).toMatchObject({ title: 'Outro', dueDate: null, completedAt: null });
      const other = await create(kind, 'Outra');
      const wrongOwner = await send('PATCH', `/${kind}/${other.id}/milestones/${created.data.id}`, {
        version: cleared.data.version,
        json: { title: 'x', ...(kind === 'goals' ? {} : { version: cleared.data.version }) },
      });
      expect(wrongOwner.status).toBe(404);
    },
  );
});
