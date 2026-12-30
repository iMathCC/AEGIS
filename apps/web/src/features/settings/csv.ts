/**
 * CSV de exportação (RFC 4180, UTF-8 com BOM para o Excel abrir acentos corretamente).
 * Células que começam com `=`, `+`, `-`, `@`, tab ou CR recebem um apóstrofo à frente: sem isso uma
 * planilha trataria texto digitado pelo usuário como fórmula (injeção de CSV). Números negativos
 * continuam números: só texto é neutralizado.
 */
export const CSV_VERSION = 'csv-export-v1';

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    text = String(value);
  } else if (typeof value === 'string') {
    text = FORMULA_START.test(value) ? `'${value}` : value;
  } else {
    text = JSON.stringify(value);
    if (FORMULA_START.test(text)) text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function toCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const columns: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  const lines = [columns.map(csvCell).join(',')];
  for (const row of rows) lines.push(columns.map((column) => csvCell(row[column])).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Tabelas exportáveis em CSV, agrupadas por área, com o nome mostrado ao usuário. */
export const CSV_TABLES: ReadonlyArray<{ area: string; table: string; label: string }> = [
  { area: 'Finanças', table: 'finance_transactions', label: 'Lançamentos' },
  { area: 'Finanças', table: 'finance_accounts', label: 'Contas' },
  { area: 'Finanças', table: 'finance_categories', label: 'Categorias' },
  { area: 'Finanças', table: 'finance_balance_items', label: 'Saldos e patrimônio' },
  { area: 'Finanças', table: 'finance_budgets', label: 'Orçamentos' },
  { area: 'Hábitos', table: 'habits', label: 'Hábitos' },
  { area: 'Hábitos', table: 'habit_rules', label: 'Pesos e folgas' },
  { area: 'Hábitos', table: 'habit_logs', label: 'Respostas por dia' },
  { area: 'Hábitos', table: 'habit_evidence', label: 'Provas de resultado' },
  { area: 'Metas', table: 'period_targets', label: 'Metas do mês e do trimestre' },
  { area: 'Metas', table: 'month_reviews', label: 'Revisões do mês' },
  { area: 'Saúde', table: 'health_metrics', label: 'Métricas' },
  { area: 'Saúde', table: 'health_observations', label: 'Observações' },
  { area: 'Treino', table: 'training_sessions', label: 'Sessões de treino' },
  { area: 'Leitura', table: 'reading_materials', label: 'Materiais' },
  { area: 'Leitura', table: 'reading_sessions', label: 'Sessões de leitura' },
  { area: 'Leitura', table: 'reading_notes', label: 'Notas' },
  { area: 'Tempo', table: 'time_entries', label: 'Registros de tempo' },
  {
    area: 'Registros pessoais',
    table: 'personal_records',
    label: 'Oportunidades, revisões e metas',
  },
];

export function csvFileName(table: string, at: Date): string {
  return `aegis-${table}-${at.toISOString().slice(0, 10)}.csv`;
}
