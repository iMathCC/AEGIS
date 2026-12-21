export interface ExportManifestLike {
  tables: ReadonlyArray<{ name: string; count: number }>;
}

export interface ExportPageLike {
  rows: Array<Record<string, unknown>>;
  nextAfter: number | null;
}

export interface ExportProgress {
  table: string;
  tableIndex: number;
  tableCount: number;
  rows: number;
}

export interface ExportFile {
  format: 'personal-os-export';
  version: 1;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
  counts: Record<string, number>;
}

/**
 * Monta o arquivo de exportação paginando tabela a tabela. Falha inteira se
 * qualquer página falhar ou se a contagem final divergir do manifesto lido no
 * início por menos linhas (nunca entrega um arquivo silenciosamente truncado).
 * Linhas criadas durante a exportação podem aumentar a contagem; isso é aceito.
 */
export async function collectExport(
  fetchManifest: (signal?: AbortSignal) => Promise<ExportManifestLike>,
  fetchPage: (table: string, after: number, signal?: AbortSignal) => Promise<ExportPageLike>,
  options: {
    now?: () => Date;
    signal?: AbortSignal;
    onProgress?: (progress: ExportProgress) => void;
  } = {},
): Promise<ExportFile> {
  const { now = () => new Date(), signal, onProgress } = options;
  const manifest = await fetchManifest(signal);
  const tables: ExportFile['tables'] = {};
  const counts: ExportFile['counts'] = {};

  for (const [index, entry] of manifest.tables.entries()) {
    const rows: Array<Record<string, unknown>> = [];
    let after = 0;
    for (;;) {
      if (signal?.aborted) throw new DOMException('Exportação cancelada.', 'AbortError');
      const page = await fetchPage(entry.name, after, signal);
      rows.push(...page.rows);
      onProgress?.({
        table: entry.name,
        tableIndex: index + 1,
        tableCount: manifest.tables.length,
        rows: rows.length,
      });
      if (page.nextAfter === null) break;
      if (page.nextAfter <= after) {
        throw new Error(`Paginação inconsistente em ${entry.name}.`);
      }
      after = page.nextAfter;
    }
    if (rows.length < entry.count) {
      throw new Error(
        `Exportação incompleta em ${entry.name}: ${rows.length} de ${entry.count} linhas.`,
      );
    }
    tables[entry.name] = rows;
    counts[entry.name] = rows.length;
  }

  return {
    format: 'personal-os-export',
    version: 1,
    exportedAt: now().toISOString(),
    tables,
    counts,
  };
}

export function exportFileName(exportedAt: string): string {
  return `personal-os-export-${exportedAt.replace(/[:.]/g, '-')}.json`;
}
