import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

const ACCENTED = 'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ';

/** Minúsculas e sem acento: "Época" e "EPOCA" são o mesmo termo. */
export function foldText(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

const FOLDED_COLUMN = [...ACCENTED].reduce(
  (inner, letter) => `replace(${inner}, '${letter}', '${foldText(letter)}')`,
  '@',
);

/**
 * Título contém o termo, sem diferenciar acentos nem maiúsculas. Usa `instr` porque o `LIKE` do
 * D1 recusa padrões com mais de 50 bytes, e o `lower` do SQLite só conhece ASCII.
 */
export function titleContains(column: SQLWrapper, term: string): SQL {
  const [before = '', after = ''] = FOLDED_COLUMN.split('@');
  return sql`instr(lower(${sql.raw(before)}${column}${sql.raw(after)}), ${foldText(term)}) > 0`;
}
