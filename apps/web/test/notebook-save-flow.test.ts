import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseNotebook } from '@/features/notebook/parse';
import { ensureHealthMetrics, replaceEntry, saveEntry } from '@/features/notebook/save';
import type { HealthEntry, TrainingEntry } from '@/features/notebook/types';
import { failure, fakeApi, offline } from './support/fake-api';

const DAY = '2026-12-22';
const weight = parseNotebook('peso 72', DAY).entries[0] as HealthEntry;
const run = {
  ...(parseNotebook('Corrida 5km 30min', DAY).entries[0] as TrainingEntry),
  durationMinutes: 30,
};
const METRICS = new Map([[weight.key as string, 'm1']]);
const CONFLICT = failure(409, 'CONFLICT', 'Já importado.');
const HEALTH = '/life/health/observations';
const TRAINING = '/life/training/sessions';

let api: ReturnType<typeof fakeApi>;
beforeEach(() => (api = fakeApi({})));
afterEach(() => {
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
});

it('cria só as métricas que faltam, depois de ler todas as páginas', async () => {
  api.on('GET /life/health/metrics', (call) =>
    call.query.cursor === undefined
      ? { data: [{ key: 'outra', id: 'm0' }], meta: { hasMore: true, nextCursor: 'c2' } }
      : { data: [{ key: weight.key, id: 'm1' }], meta: { hasMore: false } },
  );
  api.on('POST /life/health/metrics', { data: { id: 'nova' } });
  const sleep = parseNotebook('sono 8h', DAY).entries[0] as HealthEntry;
  const metrics = await ensureHealthMetrics([weight.key, sleep.key, 'desconhecida']);
  expect(metrics.get(weight.key)).toBe('m1');
  expect(metrics.get(sleep.key)).toBe('nova');
  expect(metrics.has('desconhecida')).toBe(false);
  expect(api.calls('POST /life/health/metrics').map((call) => call.body)).toEqual([
    expect.objectContaining({ key: sleep.key, externalId: `default:health:${sleep.key}` }),
  ]);
});

describe('gravar', () => {
  it('grava saúde e treino com a chave recebida', async () => {
    api.on(`POST ${HEALTH}`, { data: {} });
    api.on(`POST ${TRAINING}`, { data: {} });
    expect(await saveEntry(weight, METRICS, 'k1')).toEqual({ status: 'saved' });
    expect(await saveEntry(run, METRICS, 'k2')).toEqual({ status: 'saved' });
    expect(api.calls(`POST ${HEALTH}`)[0]).toMatchObject({
      body: { metricId: 'm1', value: 72000 },
      headers: { 'idempotency-key': 'k1' },
    });
  });

  it('sem duração ou sem métrica não envia nada', async () => {
    expect(await saveEntry({ ...run, durationMinutes: null }, METRICS, 'k')).toEqual({
      status: 'failed',
      message: 'Informe a duração em minutos.',
    });
    expect(await saveEntry(weight, new Map(), 'k')).toEqual({
      status: 'failed',
      message: 'Métrica indisponível.',
    });
  });

  it('sem rede devolve falha explicada', async () => {
    api.on(`POST ${HEALTH}`, offline);
    expect(await saveEntry(weight, METRICS, 'k')).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('Sem conexão'),
    });
  });
});

describe('anotação já importada', () => {
  const record = (over: object) => ({
    id: 'r1',
    version: 4,
    metricId: 'm1',
    externalId: null,
    correctsId: null,
    ...over,
  });

  it.each([
    ['mesmo valor', [record({ value: 72000 })], { status: 'duplicate' }],
    [
      'valor corrigido na tela',
      [record({ value: 71000, correctsId: 'r0' })],
      { status: 'different', current: { id: 'r1', version: 4 } },
    ],
    ['só outra métrica no dia', [record({ metricId: 'm9', value: 72000 })], { status: 'failed' }],
    ['registro arquivado', [], { status: 'failed' }],
  ])('saúde: %s', async (_name, data, expected) => {
    api.on(`POST ${HEALTH}`, CONFLICT);
    api.on(`GET ${HEALTH}`, { data, meta: { hasMore: false } });
    expect(await saveEntry(weight, METRICS, 'k')).toMatchObject(expected);
    expect(api.calls(`GET ${HEALTH}`)[0]?.query).toEqual({ from: DAY, to: DAY });
  });

  it.each([
    ['mesma duração', 30, { status: 'duplicate' }],
    ['outra duração', 45, { status: 'different', current: { description: '45 min' } }],
  ])('treino: %s', async (_name, durationMinutes, expected) => {
    api.on(`POST ${TRAINING}`, CONFLICT);
    api.on(`GET ${TRAINING}`, {
      data: [record({ durationMinutes, note: run.note })],
      meta: { hasMore: false },
    });
    expect(await saveEntry(run, METRICS, 'k')).toMatchObject(expected);
  });

  it('se nem a comparação responde, conta o que houve em vez de afirmar duplicata', async () => {
    api.on(`POST ${TRAINING}`, CONFLICT);
    api.on(`GET ${TRAINING}`, offline);
    expect(await saveEntry(run, METRICS, 'k')).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('Sem conexão'),
    });
  });
});

describe('substituir o registro atual', () => {
  const current = { id: 'r1', version: 4, description: '' };

  it('corrige com a versão lida e sem mudar data, métrica ou identificador', async () => {
    api.on(`PATCH ${HEALTH}/r1`, { data: {} });
    api.on(`PATCH ${TRAINING}/r1`, { data: {} });
    expect(await replaceEntry(weight, current, 'k1')).toEqual({ status: 'saved' });
    expect(await replaceEntry(run, current, 'k2')).toEqual({ status: 'saved' });
    const health = api.calls(`PATCH ${HEALTH}/r1`)[0];
    expect(health?.body).toEqual({ value: 72000, note: 'Caderno: peso 72' });
    expect(health?.headers['if-match']).toBe('4');
    expect(Object.keys(api.calls(`PATCH ${TRAINING}/r1`)[0]?.body as object).sort()).toEqual([
      'distanceMeters',
      'durationMinutes',
      'intensity',
      'note',
      'volume',
    ]);
  });

  it('recusa e duração ausente viram falha com motivo', async () => {
    api.on(`PATCH ${HEALTH}/r1`, failure(409, 'CONFLICT', 'O registro mudou.'));
    expect(await replaceEntry(weight, current, 'k')).toEqual({
      status: 'failed',
      message: 'O registro mudou.',
    });
    expect(await replaceEntry({ ...run, durationMinutes: null }, current, 'k')).toMatchObject({
      status: 'failed',
    });
  });
});
