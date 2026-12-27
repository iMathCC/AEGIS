import { encodeCursor } from '@personal-os/domain';
import { beforeEach, describe, expect, it } from 'vitest';
import { all } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };
const NOWHERE = '0193a4d0-0000-7000-8000-0000000000ff';
const DAY = '2026-03-10';

let send: Send;
beforeEach(async () => {
  send = (await freshApi()).send;
});

const create = async (path: string, json: object): Promise<Row> => {
  const created = await send<Row>('POST', path, { json });
  expect(created.message).toBeUndefined();
  return created.data;
};

describe('áreas da vida: vínculo com registro inexistente é recusado e nada é gravado', () => {
  it.each([
    [
      'finance/transactions',
      { accountId: NOWHERE, date: DAY, amountCents: 100, description: 'x', kind: 'expense' },
    ],
    [
      'finance/balance',
      { accountId: NOWHERE, date: DAY, amountCents: 100, kind: 'asset', name: 'x' },
    ],
    ['health/observations', { metricId: NOWHERE, date: DAY, value: 1 }],
    ['reading/materials', { title: 'x', goalId: NOWHERE }],
    ['reading/materials', { title: 'x', courseId: NOWHERE }],
    ['reading/sessions', { materialId: NOWHERE, date: DAY, minutes: 10 }],
    ['reading/notes', { materialId: NOWHERE, date: DAY, content: 'x' }],
    ['time/entries', { date: DAY, durationMinutes: 10, taskId: NOWHERE }],
    ['time/entries', { date: DAY, durationMinutes: 10, projectId: NOWHERE }],
    ['time/entries', { date: DAY, durationMinutes: 10, areaId: NOWHERE }],
  ])('%s %j', async (path, json) => {
    const refused = await send('POST', `/life/${path}`, { json });
    expect(refused).toMatchObject({ status: 404, message: expect.stringContaining('inexistente') });
    const list = await send<unknown[]>('GET', `/life/${path}?from=2026-01-01&to=2026-12-31`);
    expect(list.data).toEqual([]);
  });

  it('vínculos existentes são aceitos', async () => {
    const goal = await create('/goals', { areaKey: 'career', title: 'Ler' });
    const course = await create('/studies/courses', { title: 'Curso' });
    const book = { title: 'Livro', goalId: goal.id, courseId: course.id };
    expect(await create('/life/reading/materials', book)).toMatchObject(book);
    const task = await create('/tasks', { title: 'Tarefa' });
    const project = await create('/projects', { title: 'Projeto' });
    const entry = { taskId: task.id, projectId: project.id, areaId: goal['areaId'] };
    expect(
      await create('/life/time/entries', {
        date: DAY,
        durationMinutes: 10,
        ...entry,
      }),
    ).toMatchObject(entry);
  });
});

describe('cursor que não veio da API é recusado, sem erro interno', () => {
  const broken = encodeURIComponent(encodeCursor('sem-separador'));
  it.each([
    '/observations',
    '/studies/sessions',
    '/goals',
    '/projects',
    '/tasks',
    '/life/finance/transactions?from=2026-01-01&to=2026-12-31',
  ])('%s', async (path) => {
    const join = path.includes('?') ? '&' : '?';
    const { status } = await send('GET', `${path}${join}cursor=${broken}`);
    expect([400, 422]).toContain(status);
  });
});

describe('observação corrigida', () => {
  const FULL = {
    kind: 'observed_result',
    title: 'Título',
    content: 'Texto',
    observedAt: '2026-03-10T12:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    valueNum: 5,
    valueText: 'cinco',
    unit: 'km',
    evidence: [{ type: 'note', id: 'n1', label: 'Nota' }],
  };

  it('campo não enviado fica; null limpa; o vínculo pode mudar', async () => {
    const goal = await create('/goals', { areaKey: 'career', title: 'Meta' });
    const task = await create('/tasks', { title: 'Tarefa' });
    const project = await create('/projects', { title: 'Projeto' });
    const course = await create('/studies/courses', { title: 'Curso' });
    const links = {
      areaId: goal['areaId'],
      relatedGoalId: goal.id,
      relatedTaskId: task.id,
      relatedProjectId: project.id,
      relatedCourseId: course.id,
    };
    const original = await create('/observations', { ...FULL, ...links });
    const correct = (row: Row, json: object) =>
      send<Row>('POST', `/observations/${row.id}/correct`, { version: row.version, json });

    const renamed = await correct(original, { title: 'Novo' });
    expect(renamed.data).toMatchObject({ ...FULL, ...links, title: 'Novo' });
    expect(renamed.data['correctsId']).toBe(original.id);

    const empty = Object.fromEntries(
      ['content', 'valueNum', 'valueText', 'unit', ...Object.keys(links)].map((key) => [key, null]),
    );
    const cleared = await correct(renamed.data, { ...empty, evidence: [] });
    expect(cleared.data).toMatchObject({ ...empty, evidence: [], title: 'Novo' });

    // 01:00 UTC ainda é o dia anterior em São Paulo.
    const moved = await correct(cleared.data, { observedAt: '2026-03-12T01:00:00.000Z' });
    expect(moved.data['localDate']).toBe('2026-03-11');
    expect((await correct(original, { title: 'Tarde demais' })).status).toBe(409);
  });

  it('a lista pagina sem repetir nem pular', async () => {
    for (const day of ['01', '02', '03'])
      await create('/observations', {
        ...FULL,
        title: day,
        observedAt: `2026-03-${day}T12:00:00.000Z`,
      });
    const first = await send<Row[]>('GET', '/observations?limit=2');
    const second = await send<Row[]>(
      'GET',
      `/observations?limit=2&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
    );
    expect([...first.data, ...second.data].map((row) => row['title'])).toEqual(['03', '02', '01']);
    expect(second.nextCursor).toBeUndefined();
  });
});

it('filtros de tarefas e projetos combinam entre si', async () => {
  const project = await create('/projects', { title: 'A', status: 'active', priority: 'high' });
  await create('/projects', { title: 'B', status: 'active', priority: 'low' });
  const milestone = (
    await send<Row>('POST', `/projects/${project.id}/milestones`, {
      version: project.version,
      json: { title: 'Marco', version: project.version },
    })
  ).data;
  await create('/tasks', {
    title: 'Alvo',
    projectId: project.id,
    milestoneId: milestone.id,
    dueDate: DAY,
    priority: 'high',
  });
  await create('/tasks', { title: 'Solta', dueDate: '2026-05-01' });
  const titles = async (path: string) =>
    (await send<Row[]>('GET', path)).data.map((row) => row['title']);
  expect(await titles(`/tasks?projectId=${project.id}`)).toEqual(['Alvo']);
  expect(await titles(`/tasks?milestoneId=${milestone.id}&priority=high`)).toEqual(['Alvo']);
  expect(await titles('/tasks?dueAfter=2026-04-01&dueBefore=2026-06-01')).toEqual(['Solta']);
  expect(await titles('/tasks?priority=low')).toEqual([]);
  expect(await titles('/projects?status=active&priority=high')).toEqual(['A']);
});

it('cursor de projetos não serve para outro filtro de situação', async () => {
  for (const title of ['A', 'B']) await create('/projects', { title, status: 'active' });
  const page = await send<Row[]>('GET', '/projects?status=active&limit=1');
  const cursor = encodeURIComponent(page.nextCursor ?? '');
  expect((await send('GET', `/projects?status=active&limit=1&cursor=${cursor}`)).status).toBe(200);
  expect((await send('GET', `/projects?status=paused&limit=1&cursor=${cursor}`)).status).toBe(400);
});

it('alertas filtram por gravidade, área e estado', async () => {
  for (let index = 0; index < 6; index += 1)
    await create('/tasks', { title: `Atrasada ${index}`, dueDate: '2020-01-01' });
  const open = (await send<Row[]>('GET', '/intelligence/alerts')).data;
  expect(open.length).toBeGreaterThan(0);
  const [alert] = open;
  const severity = String(alert?.['severity']);
  const area = String(alert?.['area']);
  const list = async (query: string) =>
    (await send<Row[]>('GET', `/intelligence/alerts?${query}`)).data;
  expect((await list(`severity=${severity}&area=${area}`)).map((row) => row.id)).toContain(
    alert?.id,
  );
  const others = await list(`severity=${severity === 'info' ? 'risk' : 'info'}`);
  expect(others.map((row) => row.id)).not.toContain(alert?.id);
  await send('POST', `/intelligence/alerts/${alert?.id}/dismiss`, {
    version: 1,
    json: { version: 1 },
  });
  expect((await list('')).map((row) => row.id)).not.toContain(alert?.id);
  expect((await list('state=dismissed')).map((row) => row.id)).toEqual([alert?.id]);
  expect(await all('SELECT state FROM intelligence_alert_states')).toEqual([
    { state: 'dismissed' },
  ]);
});
