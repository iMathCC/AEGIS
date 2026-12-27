import { afterEach, expect, it, vi } from 'vitest';
import { loadAllRecords } from '@/features/life/load-all';
import { fakeApi } from './support/fake-api';

afterEach(() => vi.unstubAllGlobals());

it('a leitura completa pede a segunda página com período e cursor separados', async () => {
  const api = fakeApi({
    'GET /life/finance/transactions': (call) =>
      call.query.cursor === undefined
        ? { data: [{ id: 't1' }], meta: { hasMore: true, nextCursor: 'a+b/c=' } }
        : { data: [{ id: 't2' }], meta: { hasMore: false } },
  });
  const period = { from: '2026-01-01', to: '2026-01-31' };
  const records = await loadAllRecords('finance_transactions', period);
  expect(api.calls('GET /life/finance/transactions').map((call) => call.query)).toEqual([
    period,
    { ...period, cursor: 'a+b/c=' },
  ]);
  expect(records.map((record) => record.id)).toEqual(['t1', 't2']);
});
