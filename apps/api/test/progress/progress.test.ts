import { addLocalDays, localDateFor, periodRange, quarterOf } from '@personal-os/domain';
import type { HabitsMonthDto, ProgressMonthDto, ProgressYearDto } from '@personal-os/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { applyCurrentSchema, executeSql, first, resetDatabase, run } from '../db/helpers';

interface Envelope<T> {
  data: T;
}

describe('Metas, marcação automática e ano', () => {
  let client: Client;
  let today: string;
  let month: string;
  let quarter: string;
  let seq = 0;

  function send(method: string, path: string, json: object, version?: number, key?: string) {
    seq += 1;
    return client.request(path, {
      method,
      json,
      headers: {
        'Idempotency-Key': key ?? `progress-${seq}`,
        ...(version === undefined ? {} : { 'If-Match': String(version) }),
      },
    });
  }
  async function create(path: string, json: object): Promise<string> {
    const response = await send('POST', path, json);
    expect(response.status, path).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data.id;
  }
  async function get<T>(path: string): Promise<T> {
    const response = await client.request(path);
    expect(response.status, path).toBe(200);
    return (await bodyOf<Envelope<T>>(response)).data;
  }
  const target = (input: object, version?: number) =>
    send('PUT', '/progress/targets', input, version);
  const progress = () => get<ProgressMonthDto>(`/progress/month?month=${month}`);
  const study = (minutes: number, courseId?: string) =>
    create('/studies/sessions', {
      topic: 'Tópico',
      startedAt: new Date().toISOString(),
      timezone: 'UTC',
      durationMinutes: minutes,
      ...(courseId === undefined ? {} : { courseId }),
    });

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
    // Mesmo fuso das sessões criadas aqui, para o dia local coincidir.
    await run("UPDATE users SET timezone = 'UTC'");
    today = localDateFor(Date.now(), 'UTC');
    month = today.slice(0, 7);
    quarter = quarterOf(month);
  });

  it('exige sessão e recusa entradas inválidas', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request(`/progress/month?month=${month}`)).status).toBe(401);
    expect((await anonymous.request('/progress/year?year=2027')).status).toBe(401);
    expect((await client.request('/progress/month')).status).toBe(400);
    expect((await client.request('/progress/year?year=99')).status).toBe(400);
    expect((await target({ kind: 'books', period: month, ref: '', target: 1 })).status).toBe(400);
    const unknown = { kind: 'study', period: month, ref: crypto.randomUUID(), target: 60 };
    expect((await target(unknown)).status).toBe(404);
    const past = addLocalDays(`${month}-01`, -1).slice(0, 7);
    expect((await target({ kind: 'study', period: past, ref: '', target: 60 })).status).toBe(400);
  });

  it('separa o estudo da matéria com meta própria e guarda a meta original', async () => {
    const english = await create('/studies/courses', { title: 'Inglês' });
    await study(30, english);
    await study(50);
    expect((await target({ kind: 'study', period: month, ref: '', target: 100 })).status).toBe(201);
    // Sem meta própria, o inglês soma no estudo geral.
    expect((await progress()).targets).toMatchObject([{ label: 'Estudo', value: 80 }]);
    await target({ kind: 'study', period: month, ref: english, target: 600 });
    expect((await progress()).targets).toMatchObject([
      { label: 'Estudo', value: 50 },
      { label: 'Inglês', value: 30 },
    ]);
    const lower = { kind: 'study', period: month, ref: '', target: 40 };
    expect((await target(lower)).status).toBe(409);
    expect((await target(lower, 1)).status).toBe(200);
    const [first] = (await progress()).targets;
    // No dia 1º o período ainda não começou a contar: a meta original acompanha a nova.
    const changedFrom = today.endsWith('-01') ? null : 100;
    expect(first).toMatchObject({ target: 40, status: 'met', changedFrom });
    // Retirar e recriar.
    expect((await target({ ...lower, target: 0 }, 2)).status).toBe(200);
    expect((await progress()).targets).toHaveLength(1);
    expect((await target(lower)).status).toBe(200);
  });

  it('conta dias de treino por etiqueta, uma vez por dia', async () => {
    for (const activityType of ['Lower', 'Legs', 'corrida', 'musculação'])
      await create('/life/training/sessions', { activityType, date: today, durationMinutes: 40 });
    await target({ kind: 'training', period: month, ref: 'lower', target: 8 });
    await target({ kind: 'training', period: month, ref: 'cardio', target: 15 });
    expect((await progress()).targets).toMatchObject([
      { label: 'Cardio', value: 1 },
      { label: 'Lower', value: 1 },
    ]);
  });

  it('livros contam pela data de conclusão, no trimestre', async () => {
    const book = (json: object) => create('/life/reading/materials', { totalPages: 300, ...json });
    await book({ title: 'A', status: 'finished', finishedOn: today });
    await book({ title: 'B', status: 'finished' });
    await book({ title: 'Artigo', kind: 'article', status: 'finished', finishedOn: today });
    const reading = await book({ title: 'C', status: 'reading' });
    await create('/life/reading/sessions', { materialId: reading, date: today, pagesRead: 150 });
    await target({ kind: 'books', period: quarter, ref: '', target: 8 });
    const { books } = await progress();
    expect(books).toMatchObject({ quarter, finished: 1, partial: 0.5, target: { value: 1 } });
    expect(books.pagesPerWeek).toBeGreaterThan(0);
    const year = await get<ProgressYearDto>(`/progress/year?year=${today.slice(0, 4)}`);
    expect(year.books.finished.reduce((a, b) => a + b, 0)).toBe(1);
    expect(year.books.quarters.find((item) => item.quarter === quarter)?.target).toBe(8);
  });

  it('estudo e treino marcam o hábito sozinhos; a resposta manual vale mais', async () => {
    const course = await create('/studies/courses', { title: 'Inglês' });
    const auto = (ref: string | null) => ({ kind: 'study', ref, minutes: 25 });
    const general = await create('/habits', { name: 'Estudo', auto: auto(null) });
    const english = await create('/habits', { name: 'Inglês', auto: auto(course) });
    await create('/habits', { name: 'Treino', auto: { kind: 'training' } });
    const day = async () => {
      const { habits } = await get<HabitsMonthDto>(`/habits?month=${month}`);
      return habits.map((habit) => {
        const found = habit.days.find((item) => item.date === today);
        // Hoje sem resposta é "open".
        return `${habit.name}:${found?.state}:${found?.auto}`;
      });
    };
    await study(20, course);
    expect(await day()).toEqual(['Estudo:open:false', 'Inglês:open:false', 'Treino:open:false']);
    await study(10, course);
    // O curso com hábito próprio não marca o estudo geral.
    expect(await day()).toEqual(['Estudo:open:false', 'Inglês:done:true', 'Treino:open:false']);
    await create('/life/training/sessions', {
      activityType: 'Upper',
      date: today,
      durationMinutes: 50,
    });
    await study(30);
    expect(await day()).toEqual(['Estudo:done:true', 'Inglês:done:true', 'Treino:done:true']);
    await send('PUT', `/habits/${english}/logs/${today}`, { state: 'missed' });
    expect((await day())[1]).toBe('Inglês:missed:false');
    expect((await send('PATCH', `/habits/${general}`, { auto: null }, 1)).status).toBe(200);
    expect((await day())[0]).toBe('Estudo:open:false');
    const missing = { name: 'X', auto: auto(crypto.randomUUID()) };
    expect((await send('POST', '/habits', missing)).status).toBe(404);
  });

  it('revisão do mês: a mudança reaparece no seguinte e o texto não vai para a auditoria', async () => {
    const past = addLocalDays(`${month}-01`, -1).slice(0, 7);
    const review = { worked: 'segredo', hindered: '', change: 'Dormir cedo' };
    expect((await send('PUT', `/progress/reviews/${past}`, review)).status).toBe(201);
    expect((await progress()).previousChange).toBe('Dormir cedo');
    expect((await send('PUT', `/progress/reviews/${past}`, review)).status).toBe(409);
    expect((await send('PUT', `/progress/reviews/${past}`, review, 1)).status).toBe(200);
    const next = addLocalDays(periodRange(month).to, 1).slice(0, 7);
    expect((await send('PUT', `/progress/reviews/${next}`, review)).status).toBe(400);
    const { n } = await first<{ n: number }>(
      "SELECT count(*) AS n FROM audit_log WHERE after_json LIKE '%segredo%'",
    );
    expect(n).toBe(0);
  });

  it('prova de resultado: cria, mostra no ano e arquiva sem apagar', async () => {
    const habitId = await create('/habits', { name: 'Inglês' });
    const text = 'Teste: B2';
    const future = { habitId, date: addLocalDays(today, 1), text };
    expect((await send('POST', '/progress/evidence', future)).status).toBe(400);
    const id = await create('/progress/evidence', { habitId, date: today, text });
    expect((await progress()).evidence).toMatchObject([{ id, habitName: 'Inglês', text }]);
    const year = await get<ProgressYearDto>(`/progress/year?year=${today.slice(0, 4)}`);
    expect(year.habits).toMatchObject([{ name: 'Inglês', evidence: { text } }]);
    expect((await send('DELETE', `/progress/evidence/${id}`, {}, 9)).status).toBe(409);
    expect((await send('DELETE', `/progress/evidence/${id}`, {}, 1)).status).toBe(200);
    expect((await progress()).evidence).toEqual([]);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM habit_evidence')).n).toBe(1);
  });

  it('o ano soma os meses com a mesma nota da tela do mês', async () => {
    const id = await create('/habits', { name: 'Leitura' });
    const start = `${month}-01`;
    await run('UPDATE habits SET start_date = ? WHERE id = ?', start, id);
    await send('PUT', `/habits/${id}/logs/${today}`, { state: 'done' });
    const [view, year] = await Promise.all([
      get<HabitsMonthDto>(`/habits?month=${month}`),
      get<ProgressYearDto>(`/progress/year?year=${today.slice(0, 4)}`),
    ]);
    const index = Number(month.slice(5)) - 1;
    expect(year.months[index]).toEqual({ month, score: view.score, final: false });
    expect(year.habits[0]).toMatchObject({ done: view.habits[0]?.done, minutes: null });
    expect(year.months.slice(index + 1).every((item) => item.score === null)).toBe(true);
  });
});
