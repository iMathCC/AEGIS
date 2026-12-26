import { beforeEach, describe, expect, it } from 'vitest';
import { all } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

type Row = Record<string, unknown> & { id: string; version: number };

describe('totais e vínculos dos registros de vida', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  const create = async (path: string, json: Record<string, unknown>) => {
    const result = await send<Row>('POST', path, { json });
    expect(result.status, result.message).toBe(201);
    return result.data;
  };

  it('recusa moeda diferente de real, para nunca somar moedas num total', async () => {
    const usd = await send('POST', '/life/finance/accounts', {
      json: { name: 'Dólar', currency: 'USD' },
    });
    expect(usd.status).toBe(400);
    const account = await create('/life/finance/accounts', { name: 'Real', currency: 'brl' });
    expect(account.currency).toBe('BRL');
    const base = { date: '2026-12-01', amountCents: 100, currency: 'USD' };
    const attempts = [
      await send('POST', '/life/finance/transactions', {
        json: { ...base, accountId: account.id, kind: 'expense', description: 'x' },
      }),
      await send('POST', '/life/finance/balance', { json: { ...base, kind: 'asset', name: 'x' } }),
      await send('PATCH', `/life/finance/accounts/${account.id}`, {
        json: { currency: 'USD' },
        version: 1,
      }),
    ];
    expect(attempts.map((result) => result.status)).toEqual([400, 400, 400]);
  });

  it('JSON malformado na importação é erro de quem envia, com mensagem', async () => {
    for (const content of ['[{"name": ', '{"name":"x"}', '"texto"', '[null]']) {
      const result = await send<{ invalid: number }>('POST', '/life/imports/preview', {
        json: { domain: 'finance_categories', format: 'json', content },
      });
      if (content === '[null]') expect(result.data.invalid).toBe(1);
      else {
        expect(result.status, content).toBe(400);
        expect(result.message).toMatch(/JSON|lista/i);
      }
    }
  });

  it('corrigir uma nota mantém o estado da revisão espaçada', async () => {
    const material = await create('/life/reading/materials', { title: 'Livro sintético' });
    const note = await create('/life/reading/notes', {
      materialId: material.id,
      date: '2026-12-01',
      content: 'Original',
    });
    const state = {
      intervalDays: 30,
      dueOn: '2027-01-10',
      reviews: 5,
      lastReviewedOn: '2026-12-11',
    };
    const saved = await send('PUT', `/personal-records/reading_review/${note.id}`, {
      json: { data: state },
    });
    expect(saved.status, saved.message).toBeLessThan(300);
    const corrected = await send<Row>('PATCH', `/life/reading/notes/${note.id}`, {
      json: { content: 'Corrigida' },
      version: note.version,
    });
    expect(corrected.status).toBe(201);
    const reviews = await send<{ key: string; data: unknown; version: number }[]>(
      'GET',
      '/personal-records?kind=reading_review',
    );
    expect(reviews.data).toHaveLength(1);
    expect(reviews.data[0]).toMatchObject({ key: corrected.data.id, data: state });
    // A fila continua gravando na mesma revisão.
    const next = await send('PUT', `/personal-records/reading_review/${corrected.data.id}`, {
      json: { data: { ...state, reviews: 6 } },
      version: reviews.data[0]?.version ?? 0,
    });
    expect(next.status, next.message).toBe(200);
  });

  it('sessão de estudo excluída sai dos minutos', async () => {
    const session = (durationMinutes: number, startedAt: string) =>
      create('/studies/sessions', {
        topic: 'Revisão',
        startedAt,
        timezone: 'America/Sao_Paulo',
        durationMinutes,
      });
    await session(45, '2026-12-01T12:00:00.000Z');
    const removed = await session(30, '2026-12-02T12:00:00.000Z');
    const minutes = async () => {
      const result = await send<{ summary: { totalMinutes: number } }>(
        'GET',
        '/studies/dashboard?from=2026-12-01&to=2026-12-07',
      );
      return result.data.summary.totalMinutes;
    };
    expect(await minutes()).toBe(75);
    const deleted = await send('DELETE', `/studies/sessions/${removed.id}`, {
      version: removed.version,
    });
    expect(deleted.status).toBeLessThan(300);
    expect(await minutes()).toBe(45);
  });

  describe('resumos com mais de 200 registros', () => {
    const bulk = (table: string, columns: string, values: string) =>
      all(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
        INSERT INTO ${table} (id, date, source_id, origin_kind, ${columns})
        SELECT '${table}-' || i, '2026-12-01', 'src_manual', 'observed', ${values} FROM n`);

    it('somam todos', async () => {
      const metric = await create('/life/health/metrics', {
        key: 'agua',
        label: 'Água',
        unit: 'ml',
      });
      const material = await create('/life/reading/materials', { title: 'Livro sintético' });
      await bulk('health_observations', 'metric_id, value', `'${metric.id}', 1`);
      await bulk('training_sessions', 'activity_type, duration_minutes', `'corrida', 1`);
      await bulk('reading_sessions', 'material_id, minutes', `'${material.id}', 1`);
      await bulk('time_entries', 'duration_minutes', '1');
      const period = 'from=2026-12-01&to=2026-12-07';
      const health = await send<{ metrics: { observationCount: number }[] }>(
        'GET',
        `/life/health/summary?${period}`,
      );
      const training = await send<Row>('GET', `/life/training/summary?${period}`);
      const reading = await send<Row>('GET', `/life/reading/summary?${period}`);
      const time = await send<Row>('GET', `/life/time/summary?${period}`);
      expect(health.data.metrics[0]?.observationCount).toBe(250);
      expect(training.data.durationMinutes).toBe(250);
      expect(reading.data.minutes).toBe(250);
      expect(time.data.observedMinutes).toBe(250);
    });
  });
});
