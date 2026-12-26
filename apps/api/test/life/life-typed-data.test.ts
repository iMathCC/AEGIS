import { beforeEach, describe, expect, it } from 'vitest';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };
interface Preview {
  rows: { status: string; record: Record<string, unknown> | null; issues: { message: string }[] }[];
}

describe('dados digitados e importados', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  describe('duração ao corrigir um intervalo', () => {
    const interval = (from: string, to: string) => ({
      startAt: `2026-12-01T${from}:00.000Z`,
      endAt: `2026-12-01T${to}:00.000Z`,
    });
    const create = async (extra: Record<string, unknown> = {}) =>
      (
        await send<Row>('POST', '/life/time/entries', {
          json: { date: '2026-12-01', ...interval('09:00', '10:00'), ...extra },
        })
      ).data;
    const correct = (row: Row, json: Record<string, unknown>) =>
      send<Row>('PATCH', `/life/time/entries/${row.id}`, { json, version: row.version });

    it('recalcula pelo novo intervalo', async () => {
      const result = await correct(await create(), interval('09:00', '12:00'));
      expect(result.data.durationMinutes).toBe(180);
    });

    it('recalcula quando a tela reenvia a duração antiga', async () => {
      const result = await correct(await create(), {
        ...interval('09:00', '12:00'),
        durationMinutes: 60,
      });
      expect(result.data.durationMinutes).toBe(180);
    });

    it('respeita a duração informada de novo e a pausa quando o intervalo só muda de lugar', async () => {
      const informed = await correct(await create(), {
        ...interval('09:00', '12:00'),
        durationMinutes: 150,
      });
      expect(informed.data.durationMinutes).toBe(150);
      const paused = await correct(
        await create({ durationMinutes: 45 }),
        interval('14:00', '15:00'),
      );
      expect(paused.data.durationMinutes).toBe(45);
    });

    it('mantém a duração ao mudar outro campo ou remover o intervalo', async () => {
      const note = await correct(await create(), { note: 'Sintética' });
      expect(note.data.durationMinutes).toBe(60);
      const removed = await correct(note.data, { startAt: null, endAt: null });
      expect(removed.data).toMatchObject({ durationMinutes: 60, startAt: null, endAt: null });
    });

    it('recusa intervalo sem duração possível, com mensagem', async () => {
      const long = { startAt: '2026-12-01T09:00:00.000Z', endAt: '2026-12-03T09:00:00.000Z' };
      const created = await send('POST', '/life/time/entries', {
        json: { date: '2026-12-01', ...long },
      });
      const corrected = await correct(await create(), long);
      for (const result of [created, corrected]) {
        expect(result.status).toBe(400);
        expect(result.message).toMatch(/entre 1 minuto e 24 horas/);
      }
    });
  });

  describe('importação', () => {
    const preview = (domain: string, content: string, format = 'csv') =>
      send<Preview>('POST', '/life/imports/preview', { json: { domain, format, content } });

    it.each([
      ['finance_accounts', 'name,initial_balance\nConta,12', /initial_balance.*centavos/],
      ['training_sessions', 'atividade,data,duracao\ncorrida,2026-12-01,2', /duracao.*minutos/],
      [
        'training_sessions',
        'atividade,data,duration_minutes,distancia\ncorrida,2026-12-01,30,5',
        /distancia.*metros/,
      ],
      ['time_entries', 'data,duracao\n2026-12-01,2', /duracao.*minutos/],
    ])('recusa coluna sem unidade em %s', async (domain, content, message) => {
      const csv = await preview(domain, content);
      expect(csv.status).toBe(400);
      expect(csv.message).toMatch(message);
      const [header = '', values = ''] = content.split('\n');
      const record = Object.fromEntries(
        header.split(',').map((key, index) => [key, values.split(',')[index]]),
      );
      const json = await preview(domain, JSON.stringify([record]), 'json');
      expect(json.status).toBe(400);
      expect(json.message).toMatch(message);
    });

    it('aceita as colunas que dizem a unidade, inclusive saldo negativo', async () => {
      const account = await preview(
        'finance_accounts',
        'name,saldo_inicial_centavos\nConta,-15000',
      );
      expect(account.data.rows[0]?.record).toMatchObject({ initialBalanceCents: -15000 });
      const training = await preview(
        'training_sessions',
        'atividade,data,duracao_minutos,distancia_metros\ncorrida,2026-12-01,30,5000',
      );
      expect(training.data.rows[0]?.record).toMatchObject({
        durationMinutes: 30,
        distanceMeters: 5000,
      });
    });

    it('exige que o valor de saúde diga a unidade da métrica', async () => {
      const metric = await send<Row>('POST', '/life/health/metrics', {
        json: { key: 'peso', label: 'Peso', unit: 'g' },
      });
      const id = metric.data.id;
      const result = await preview(
        'health_observations',
        [
          'metrica,data,valor,unidade',
          `${id},2026-12-01,72500,g`,
          `${id},2026-12-02,72,kg`,
          `${id},2026-12-03,72,`,
          'inexistente,2026-12-04,72,g',
        ].join('\n'),
      );
      expect(result.data.rows.map((row) => row.status)).toEqual([
        'valid',
        'invalid',
        'invalid',
        'invalid',
      ]);
      expect(result.data.rows[1]?.issues[0]?.message).toMatch(/"kg".*"g"/);
      expect(result.data.rows[2]?.issues[0]?.message).toMatch(/unidade/i);
      expect(result.data.rows[3]?.issues[0]?.message).toMatch(/Métrica inexistente/);
    });

    it('não lê separador de milhar como decimal', async () => {
      const result = await preview(
        'finance_accounts',
        'name,initial_balance_cents\nA,1.000\nB,1000',
      );
      expect(result.data.rows.map((row) => row.status)).toEqual(['invalid', 'valid']);
    });

    it('texto formado só por números continua texto', async () => {
      const result = await preview('reading_materials', 'titulo,total_pages\n1984,328');
      expect(result.data.rows[0]?.record).toMatchObject({ title: '1984', totalPages: 328 });
    });

    it('intervalo longo demais invalida só a própria linha', async () => {
      const result = await preview(
        'time_entries',
        [
          'data,inicio,fim',
          '2026-12-01,2026-12-01T09:00:00.000Z,2026-12-03T09:00:00.000Z',
          '2026-12-01,2026-12-01T09:00:00.000Z,2026-12-01T10:00:00.000Z',
        ].join('\n'),
      );
      expect(result.data.rows.map((row) => row.status)).toEqual(['invalid', 'valid']);
    });

    it('acusa campo desconhecido também em JSON', async () => {
      const result = await preview(
        'finance_accounts',
        JSON.stringify([{ name: 'Conta', saldo: 100 }]),
        'json',
      );
      expect(result.status).toBe(400);
      expect(result.message).toMatch(/saldo/);
    });
  });
});
