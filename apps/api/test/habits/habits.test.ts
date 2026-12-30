import { addLocalDays, localDateFor } from '@personal-os/domain';
import type { HabitsMonthDto, HabitsTodayDto } from '@personal-os/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyCurrentSchema, executeSql, first, resetDatabase, run } from '../db/helpers';

interface Envelope<T> {
  data: T;
}

describe('Tracker de hábitos', () => {
  let client: Client;
  let today: string;
  let seq = 0;

  function send(method: string, path: string, json: object, version?: number, key?: string) {
    seq += 1;
    return client.request(path, {
      method,
      json,
      headers: {
        'Idempotency-Key': key ?? `habit-${seq}`,
        ...(version === undefined ? {} : { 'If-Match': String(version) }),
      },
    });
  }
  async function create(input: object): Promise<string> {
    const response = await send('POST', '/habits', input);
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data.id;
  }
  const log = (id: string, date: string, state: string, version?: number, key?: string) =>
    send('PUT', `/habits/${id}/logs/${date}`, { state }, version, key);
  async function month(value = today.slice(0, 7)): Promise<HabitsMonthDto> {
    const response = await client.request(`/habits?month=${value}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<HabitsMonthDto>>(response)).data;
  }
  async function current(): Promise<HabitsTodayDto> {
    const response = await client.request('/habits/today');
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<HabitsTodayDto>>(response)).data;
  }
  /** Antecipa o início direto no banco: a API só aceita meses abertos, e o teste roda em qualquer dia. */
  const startOn = (id: string, date: string) =>
    run('UPDATE habits SET start_date = ? WHERE id = ?', date, id);

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
    const user = await first<{ timezone: string }>('SELECT timezone FROM users LIMIT 1');
    today = localDateFor(Date.now(), user.timezone);
  });

  it('exige sessão, consulta estrita e corpo fechado', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request('/habits/today')).status).toBe(401);
    expect((await anonymous.request('/habits?month=2027-01')).status).toBe(401);
    expect((await client.request('/habits')).status).toBe(400);
    expect((await client.request('/habits?month=2027-13')).status).toBe(400);
    expect((await send('POST', '/habits', { name: '  ' })).status).toBe(400);
    expect((await send('POST', '/habits', { name: 'A', weight: 6 })).status).toBe(400);
    expect((await send('POST', '/habits', { name: 'A', extra: 1 })).status).toBe(400);
    const week = [0, 1, 2, 3, 4, 5, 6];
    expect((await send('POST', '/habits', { name: 'A', restDays: week })).status).toBe(400);
    expect((await send('POST', '/habits', { name: 'A', restDays: [1, 1] })).status).toBe(400);
    expect((await log('nao-uuid', today, 'done')).status).toBe(400);
  });

  it('cria, responde hoje, desfaz e audita', async () => {
    const id = await create({ name: 'Leitura', minimum: '10 páginas' });
    let view = await current();
    expect(view.habits).toMatchObject([{ name: 'Leitura', minimum: '10 páginas' }]);
    expect(view.habits[0]?.day).toMatchObject({ date: today, version: null });

    expect((await log(id, today, 'done')).status).toBe(201);
    view = await current();
    expect(view.habits[0]?.day).toEqual({ date: today, state: 'done', version: 1, auto: false });
    expect((await month()).score).toBe(10);

    expect((await log(id, today, 'cleared', 1)).status).toBe(200);
    expect((await current()).habits[0]?.day).toEqual({
      date: today,
      state: 'open',
      version: 2,
      auto: false,
    });
    // O mínimo é texto livre: não entra na auditoria.
    expect(await all("SELECT id FROM audit_log WHERE after_json LIKE '%10 páginas%'")).toEqual([]);
    const audit = await all<{ entity_type: string; action: string }>(
      "SELECT entity_type, action FROM audit_log WHERE entity_type LIKE 'habit%' ORDER BY id",
    );
    expect(audit).toEqual([
      { entity_type: 'habit', action: 'create' },
      { entity_type: 'habit_log', action: 'create' },
      { entity_type: 'habit_log', action: 'update' },
    ]);
  });

  it('repetir o mesmo envio não grava em dobro; versão divergente devolve 409', async () => {
    const id = await create({ name: 'Leitura' });
    expect((await log(id, today, 'done', undefined, 'mesma')).status).toBe(201);
    const replay = await log(id, today, 'done', undefined, 'mesma');
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM habit_logs')).n).toBe(1);
    expect((await log(id, today, 'missed')).status).toBe(409);
    expect((await log(id, today, 'missed', 9)).status).toBe(409);
  });

  it('recusa dia futuro, dia fora do hábito, hábito inexistente e mês encerrado', async () => {
    const id = await create({ name: 'Leitura' });
    expect((await log(id, addLocalDays(today, 1), 'done')).status).toBe(400);
    expect((await log(id, addLocalDays(today, -1), 'done')).status).toBe(404);
    expect((await log(crypto.randomUUID(), today, 'done')).status).toBe(404);
    await startOn(id, addLocalDays(today, -100));
    expect((await log(id, addLocalDays(today, -70), 'done')).status).toBe(400);
    const old = { name: 'Antigo', startDate: addLocalDays(today, -70) };
    expect((await send('POST', '/habits', old)).status).toBe(400);
  });

  it('dia sem resposta fica pendente dois dias e depois vira falta', async () => {
    const id = await create({ name: 'Leitura' });
    await startOn(id, addLocalDays(today, -4));
    expect((await current()).pending.map((item) => item.day.date)).toEqual([
      addLocalDays(today, -2),
      addLocalDays(today, -1),
    ]);
    const late = addLocalDays(today, -3);
    const day = (await month(late.slice(0, 7))).habits[0]?.days.find((d) => d.date === late);
    expect(day?.state).toBe('missed');
  });

  it('limita a duas folgas justificadas por mês, somando os hábitos', async () => {
    const ids = [];
    for (const name of ['A', 'B', 'C']) ids.push(await create({ name }));
    const [a = '', b = '', c = ''] = ids;
    expect((await log(a, today, 'excused')).status).toBe(201);
    expect((await log(b, today, 'excused')).status).toBe(201);
    expect((await log(c, today, 'excused')).status).toBe(400);
    expect((await month()).excusedUsed).toBe(2);
    // Trocar uma folga por outra resposta libera a vaga.
    expect((await log(a, today, 'done', 1)).status).toBe(200);
    expect((await log(c, today, 'excused')).status).toBe(201);
  });

  it('mudar peso e folga vale do mês atual em diante, sem reescrever o passado', async () => {
    const id = await create({ name: 'Inglês', weight: 1, restDays: [0] });
    const past = addLocalDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
    await startOn(id, `${past}-01`);
    await run('UPDATE habit_rules SET effective_from = ? WHERE habit_id = ?', past, id);
    expect((await send('PATCH', `/habits/${id}`, { weight: 2, restDays: [] }, 1)).status).toBe(200);
    expect((await month()).habits[0]).toMatchObject({ weight: 2, restDays: [], version: 2 });
    expect((await month(past)).habits[0]).toMatchObject({ weight: 1, restDays: [0] });
    expect((await send('PATCH', `/habits/${id}`, { weight: 3 }, 1)).status).toBe(409);
    expect((await send('PATCH', `/habits/${id}`, { weight: 3 }, 2)).status).toBe(200);
    expect((await first<{ n: number }>('SELECT count(*) AS n FROM habit_rules')).n).toBe(2);
  });

  it('encerrar preserva o histórico e libera o nome', async () => {
    const id = await create({ name: 'Leitura' });
    await log(id, today, 'done');
    expect((await send('POST', '/habits', { name: 'leitura' })).status).toBe(409);
    expect((await send('PATCH', `/habits/${id}`, { archive: true }, 1)).status).toBe(200);
    expect((await month()).habits[0]).toMatchObject({ endDate: today, done: 1 });
    expect((await send('PATCH', `/habits/${id}`, { name: 'X' }, 2)).status).toBe(404);
    await create({ name: 'Leitura' });
  });

  it('hábito com início futuro só aparece no mês em que começa', async () => {
    const start = `${addLocalDays(`${today.slice(0, 7)}-28`, 5).slice(0, 7)}-01`;
    const id = await create({ name: 'Leitura', startDate: start, restDays: [0] });
    expect((await current()).habits).toEqual([]);
    expect((await month()).habits).toEqual([]);
    const next = await month(start.slice(0, 7));
    expect(next.habits[0]?.days[0]?.state).toMatch(/upcoming|rest/);
    expect(next).toMatchObject({ score: null, best: 10, projected: null });
    expect((await send('PATCH', `/habits/${id}`, { weight: 2 }, 1)).status).toBe(200);
    expect((await month(start.slice(0, 7))).habits[0]?.weight).toBe(2);
  });

  it('aceita no máximo oito hábitos ativos', async () => {
    for (let i = 1; i <= 8; i += 1) await create({ name: `H${i}` });
    expect((await send('POST', '/habits', { name: 'H9' })).status).toBe(400);
  });
});
