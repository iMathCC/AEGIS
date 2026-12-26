import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, lifeApi } from '../src/lib/api';
import { parseNotebook } from '../src/features/notebook/parse';
import type { NotebookEntry } from '../src/features/notebook/types';
import { externalIdFor, replaceEntry, saveEntry } from '../src/features/notebook/save';

const metrics = new Map([['peso', 'metric-1']]);
const entryOf = (text: string) => parseNotebook(text, '2026-12-22').entries[0] as NotebookEntry;
const weight = entryOf('peso 73');
const run = entryOf('Corrida 5km 30min');

function conflictWith(items: readonly Record<string, unknown>[]) {
  vi.spyOn(lifeApi, 'create').mockRejectedValue(new ApiError(409, 'CONFLICT', 'Conflito.'));
  return vi.spyOn(lifeApi, 'list').mockResolvedValue({ items } as never);
}

const observation = (value: number, extra: Record<string, unknown> = {}) => ({
  id: 'obs-1',
  version: 2,
  metricId: 'metric-1',
  date: '2026-12-22',
  value,
  externalId: externalIdFor(weight),
  note: 'Caderno: peso 72',
  ...extra,
});

afterEach(() => vi.restoreAllMocks());

describe('409 ao salvar uma anotação do caderno', () => {
  it('mesmo valor é repetição', async () => {
    const list = conflictWith([observation(73_000)]);
    expect(await saveEntry(weight, metrics, 'chave')).toEqual({ status: 'duplicate' });
    expect(list.mock.calls[0]?.[1]).toEqual({ from: '2026-12-22', to: '2026-12-22' });
  });

  it('valor diferente é informado, com o registro atual', async () => {
    conflictWith([observation(9, { id: 'outra', metricId: 'metric-2' }), observation(72_000)]);
    expect(await saveEntry(weight, metrics, 'chave')).toEqual({
      status: 'different',
      current: { id: 'obs-1', version: 2, description: '72 kg' },
    });
  });

  it('reconhece o registro já corrigido, que perde o identificador externo', async () => {
    conflictWith([observation(73_000, { externalId: null })]);
    expect(await saveEntry(weight, metrics, 'chave')).toEqual({ status: 'duplicate' });
  });

  it('treino com outra duração não é repetição', async () => {
    if (run.kind !== 'training') throw new Error('esperava treino');
    const saved = { ...run, id: 'tr-1', version: 1, externalId: externalIdFor(run) };
    conflictWith([saved]);
    expect(await saveEntry(run, metrics, 'chave')).toEqual({ status: 'duplicate' });
    conflictWith([{ ...saved, externalId: null, durationMinutes: 45 }]);
    expect(await saveEntry(run, metrics, 'chave')).toEqual({
      status: 'different',
      current: { id: 'tr-1', version: 1, description: '45 min' },
    });
  });

  it('sem registro ativo, não afirma que já está salvo', async () => {
    conflictWith([]);
    const outcome = await saveEntry(weight, metrics, 'chave');
    expect(outcome.status).toBe('failed');
    expect(outcome.status === 'failed' && outcome.message).toMatch(/arquivado/);
  });

  it('falha ao consultar vira mensagem, não sucesso', async () => {
    conflictWith([]).mockRejectedValue(new ApiError(500, 'INTERNAL', 'x'));
    expect((await saveEntry(weight, metrics, 'chave')).status).toBe('failed');
  });

  it('substituir corrige o registro atual com a versão lida', async () => {
    const correct = vi.spyOn(lifeApi, 'correct').mockResolvedValue({} as never);
    const current = { id: 'obs-1', version: 2, description: '72 kg' };
    expect(await replaceEntry(weight, current, 'chave')).toEqual({ status: 'saved' });
    expect(correct).toHaveBeenCalledWith(
      'health_observations',
      'obs-1',
      { value: 73_000, note: 'Caderno: peso 73' },
      'chave',
      2,
    );
    correct.mockRejectedValue(new ApiError(409, 'CONFLICT', 'x'));
    expect((await replaceEntry(weight, current, 'chave')).status).toBe('failed');
  });
});
