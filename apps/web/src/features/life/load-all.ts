import type { LifeDomainDto } from '@personal-os/shared';
import { lifeApi, type LifePeriod } from '@/lib/api';

const MAX_PAGES = 20;

/** Período aberto para domínios sem coluna de data (contas, categorias, métricas). */
export const ALL_TIME: LifePeriod = { from: '1970-01-01', to: '2999-12-31' };

/** Lê todas as páginas (teto defensivo de 20) de uma listagem de dados de vida. */
export async function loadAllRecords<D extends LifeDomainDto>(
  domain: D,
  period: LifePeriod,
  signal?: AbortSignal,
) {
  const items = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await lifeApi.list(domain, period, cursor, signal);
    items.push(...result.items);
    if (result.nextCursor === undefined) break;
    cursor = result.nextCursor;
  }
  return items;
}
