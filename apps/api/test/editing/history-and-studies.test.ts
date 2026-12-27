import { beforeEach, describe, expect, it } from 'vitest';
import { all, executeSql } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };
const NOWHERE = '0193a4d0-0000-7000-8000-0000000000ff';

let send: Send;
beforeEach(async () => {
  send = (await freshApi()).send;
});

const study = async (day: string, durationMinutes: number, courseId?: string) => {
  const created = await send<Row>('POST', '/studies/sessions', {
    json: {
      topic: `Tópico ${day}`,
      startedAt: `${day}T15:00:00.000Z`,
      timezone: 'UTC',
      durationMinutes,
      ...(courseId === undefined ? {} : { courseId }),
    },
  });
  expect(created.status, created.message).toBe(201);
  return created.data;
};

describe('alerta de queda no estudo', () => {
  const PERIOD = 'from=2026-03-08&to=2026-03-14&comparison=custom';
  it.each([
    ['queda de 50%', 30, 1],
    ['queda de 10%', 54, 0],
    ['estável', 60, 0],
    ['alta', 90, 0],
  ])('%s', async (_name, minutes, expected) => {
    for (const day of ['01', '02', '03', '04', '05']) await study(`2026-03-${day}`, 60);
    for (const day of ['08', '09', '10', '11', '12']) await study(`2026-03-${day}`, minutes);
    const { data, status } = await send<{ title: string; reason: string }[]>(
      'GET',
      `/intelligence/alerts?${PERIOD}`,
    );
    expect(status).toBe(200);
    const drops = data.filter((alert) => alert.reason.startsWith('Tempo de estudo caiu'));
    expect(drops).toHaveLength(expected);
    if (expected === 1) expect(drops[0]?.reason).toContain('caiu 50%');
  });
});

describe('painel de desempenho com histórico', () => {
  it('capacidade declarada é proporcional ao período e o tempo medido vem dos registros', async () => {
    await executeSql(`INSERT INTO tasks
      (id,title,status,priority,source_id,version,created_at,updated_at,estimate_minutes)
      VALUES ('t1','Tarefa','todo','high','src_manual',1,
        '2026-03-09T12:00:00.000Z','2026-03-09T12:00:00.000Z',50);`);
    for (const day of ['08', '09', '10', '11'])
      await send('POST', '/life/time/entries', {
        json: { date: `2026-03-${day}`, durationMinutes: 30 },
      });
    const read = async (kind: string) => {
      const { data, status } = await send<{
        execution: { measuredMinutes: number | null; limitations: string[] }[];
        projections: { domain: string }[];
      }>('GET', `/intelligence/performance?reviewKind=${kind}&from=2026-03-08&to=2026-03-21`);
      expect(status).toBe(200);
      return data;
    };
    const monthly = await read('monthly');
    expect(monthly.execution[0]).toMatchObject({ measuredMinutes: 120 });
    expect(monthly.projections.map((item) => item.domain)).toContain('time');
    expect((await read('quarterly')).execution[0]).toMatchObject({ measuredMinutes: 120 });
  });

  it('sem registros de tempo, o tempo medido é desconhecido, não zero', async () => {
    const { data } = await send<{ execution: { measuredMinutes: number | null }[] }>(
      'GET',
      '/intelligence/performance?reviewKind=monthly',
    );
    expect(data.execution[0]?.measuredMinutes).toBeNull();
  });
});

describe('estudos: metas e recusas', () => {
  const goal = (title: string, startDate: string, targetDate: string) =>
    send<Row>('POST', '/studies/goals', {
      json: { title, startDate, targetDate, targetMinutes: 100 },
    });

  it('progresso usa o período da meta, não o da tela; a série mostra só o trecho em comum', async () => {
    expect((await goal('Longa', '2026-01-01', '2026-06-30')).status).toBe(201);
    expect((await goal('Futura', '2026-08-01', '2026-08-31')).status).toBe(201);
    await study('2026-02-01', 40);
    await study('2026-03-10', 20);
    const { data } = await send<
      { title: string; progress: { percent: number | null }; progressSeries: unknown[] }[]
    >('GET', '/studies/goals?from=2026-03-01&to=2026-03-31');
    const byTitle = Object.fromEntries(data.map((item) => [item.title, item]));
    expect(byTitle['Longa']?.progress.percent).toBe(60);
    expect(byTitle['Longa']?.progressSeries).toHaveLength(31);
    expect(byTitle['Futura']).toMatchObject({ progress: { percent: null }, progressSeries: [] });
  });

  it('meta invertida ou repetida é recusada', async () => {
    expect((await goal('Invertida', '2026-03-10', '2026-03-01')).status).toBe(400);
    expect((await goal('Única', '2026-03-01', '2026-03-10')).status).toBe(201);
    expect((await goal('Única', '2026-04-01', '2026-04-10')).status).toBe(409);
    expect((await send<Row[]>('GET', '/studies/goals?from=2026-03-01&to=2026-03-31')).data).toEqual(
      [expect.objectContaining({ title: 'Única' })],
    );
  });

  it('o filtro por curso não muda o progresso da meta', async () => {
    const course = await send<Row>('POST', '/studies/courses', { json: { title: 'Curso' } });
    await goal('Geral', '2026-03-01', '2026-03-31');
    await study('2026-03-05', 30, course.data.id);
    await study('2026-03-06', 20);
    const { data } = await send<{
      goals: { progress: { percent: number | null } }[];
      byCourse: unknown[];
    }>('GET', `/studies/dashboard?from=2026-03-01&to=2026-03-31&courseId=${course.data.id}`);
    expect(data.goals[0]?.progress.percent).toBe(50);
    expect(data.byCourse).toEqual([expect.objectContaining({ title: 'Curso', minutes: 30 })]);
  });

  it.each([
    `/studies/sessions/${NOWHERE}`,
    `/studies/sessions/${NOWHERE}/observations`,
    `/studies/series?from=2026-03-01&to=2026-03-31&courseId=${NOWHERE}`,
    `/studies/dashboard?from=2026-03-01&to=2026-03-31&courseId=${NOWHERE}`,
  ])('404 em %s', async (path) => {
    expect((await send('GET', path)).status).toBe(404);
  });

  it('excluir ou corrigir algo inexistente, repetido ou desatualizado não grava nada', async () => {
    const session = await study('2026-03-05', 30);
    const remove = (id: string, version: number) =>
      send('DELETE', `/studies/sessions/${id}`, { version });
    expect((await remove(NOWHERE, 1)).status).toBe(404);
    expect((await remove(session.id, 9)).status).toBe(409);
    expect((await send('GET', `/studies/sessions/${session.id}`)).status).toBe(200);

    const observations = await send<Row[]>('GET', `/studies/sessions/${session.id}/observations`);
    const correct = (id: string) =>
      send('POST', `/studies/observations/${id}/supersede`, { json: { valueNum: 45 } });
    const id = observations.data[0]?.id ?? '';
    expect((await correct(NOWHERE)).status).toBe(404);
    expect((await correct(id)).status).toBeLessThan(300);
    expect((await correct(id)).status).toBe(409);
    expect(
      await all('SELECT value_num AS v FROM metric_observations WHERE superseded_by IS NULL'),
    ).toEqual([{ v: 45 }]);

    expect((await remove(session.id, session.version)).status).toBe(200);
    expect((await remove(session.id, session.version)).status).toBe(409);
    expect((await send('GET', `/studies/sessions/${session.id}`)).status).toBe(404);
  });
});

describe('linha do tempo', () => {
  it('filtra por período, tipo e área; cada item leva ao registro certo', async () => {
    const goal = (await send<Row>('POST', '/goals', { json: { areaKey: 'career', title: 'Meta' } }))
      .data;
    const project = (await send<Row>('POST', '/projects', { json: { title: 'Projeto' } })).data;
    const task = (await send<Row>('POST', '/tasks', { json: { title: 'Tarefa' } })).data;
    await study('2026-03-05', 30);
    const links = async (query: string) =>
      (await send<{ href: string | null }[]>('GET', `/intelligence/timeline?${query}`)).data.map(
        (event) => event.href,
      );
    expect((await links('')).sort()).toEqual(
      [
        '/estudos',
        `/objetivos/${goal.id}`,
        `/projetos/${project.id}`,
        `/tarefas/${task.id}`,
      ].sort(),
    );
    expect(await links('area=tasks')).toEqual([`/tarefas/${task.id}`]);
    expect(await links('from=2020-01-01&to=2020-01-31')).toEqual([]);
    expect(await links('from=2020-01-01')).toHaveLength(4);
    const inverted = await send('GET', '/intelligence/timeline?from=2026-02-01&to=2026-01-01');
    expect(inverted.status).toBe(400);
    expect((await send('GET', '/intelligence/timeline?cursor=invalido')).status).toBe(400);
  });
});
