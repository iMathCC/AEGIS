import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * `coluna IN (lista)` com UM só parâmetro, seja qual for o tamanho da lista.
 *
 * O D1 aceita no máximo 100 parâmetros por consulta, então `inArray` e
 * `IN (?, ?, …)` falham quando a lista cresce com o uso. Toda lista de tamanho
 * variável passa por aqui; o ESLint recusa as outras formas.
 */
export function inList(column: SQLWrapper, values: readonly string[]): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`;
}
