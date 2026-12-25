import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { ApiError, authApi, exportApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { markBackupDone } from './backup-reminder';
import { CSV_TABLES, csvFileName, toCsv } from './csv';
import { collectExport, exportFileName, type ExportProgress } from './export-data';

type State =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'done'; fileName: string; rows: number; tables: number }
  | { status: 'error'; message: string };

function download(fileName: string, content: string, type = 'application/json'): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function ExportSection() {
  const [state, setState] = useState<State>({ status: 'idle' });

  async function handleExport(): Promise<void> {
    setState({ status: 'running', progress: null });
    try {
      const run = () =>
        collectExport(exportApi.manifest, exportApi.page, {
          onProgress: (progress) => setState({ status: 'running', progress }),
        });
      let file;
      try {
        file = await run();
      } catch (error) {
        // A exportação exige passkey recente: pede a confirmação uma vez e repete.
        if (!(error instanceof ApiError) || error.status !== 403) throw error;
        const options = await authApi.reauthOptions();
        const credential = await startAuthentication({ optionsJSON: options.options });
        await authApi.reauthVerify({ challengeId: options.challengeId, credential });
        file = await run();
      }
      const fileName = exportFileName(file.exportedAt);
      download(fileName, JSON.stringify(file, null, 2));
      markBackupDone();
      setState({
        status: 'done',
        fileName,
        rows: Object.values(file.counts).reduce((sum, n) => sum + n, 0),
        tables: Object.keys(file.counts).length,
      });
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Não foi possível exportar.',
      });
    }
  }

  const [csvTable, setCsvTable] = useState<string>(CSV_TABLES[0]?.table ?? '');
  const [csvState, setCsvState] = useState<
    | { status: 'idle' }
    | { status: 'running' }
    | { status: 'done'; message: string }
    | { status: 'error'; message: string }
  >({ status: 'idle' });

  async function handleCsv(): Promise<void> {
    setCsvState({ status: 'running' });
    try {
      const only = (name: string) => name === csvTable;
      const run = () =>
        collectExport(async (signal) => {
          const manifest = await exportApi.manifest(signal);
          return { tables: manifest.tables.filter((t) => only(t.name)) };
        }, exportApi.page);
      let file;
      try {
        file = await run();
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 403) throw error;
        const options = await authApi.reauthOptions();
        const credential = await startAuthentication({ optionsJSON: options.options });
        await authApi.reauthVerify({ challengeId: options.challengeId, credential });
        file = await run();
      }
      const rows = file.tables[csvTable] ?? [];
      const fileName = csvFileName(csvTable, new Date(file.exportedAt));
      download(fileName, toCsv(rows), 'text/csv;charset=utf-8');
      setCsvState({ status: 'done', message: `${rows.length} linhas em ${fileName}.` });
    } catch (error) {
      setCsvState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Não foi possível exportar.',
      });
    }
  }

  const running = state.status === 'running';

  return (
    <section aria-labelledby="export-title" className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 id="export-title" className="font-display text-xl font-semibold">
        Exportar meus dados
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Baixa um arquivo JSON com todos os seus registros (metas, projetos, tarefas, estudos,
        observações, revisões, finanças, saúde, histórico e auditoria). Não inclui passkeys, sessões
        nem códigos de recuperação. O arquivo é gerado neste dispositivo e contém dados pessoais:
        guarde-o em local seguro. Para restaurar o sistema por completo, use o backup operacional (
        <span className="font-mono">backup:d1</span>).
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button variant="outline" disabled={running} onClick={() => void handleExport()}>
          {running ? 'Exportando…' : 'Exportar dados (JSON)'}
        </Button>
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          {state.status === 'running' && state.progress !== null
            ? `Tabela ${state.progress.tableIndex} de ${state.progress.tableCount}: ${state.progress.table} (${state.progress.rows} linhas)`
            : null}
          {state.status === 'done'
            ? `Exportado: ${state.rows} linhas em ${state.tables} tabelas (${state.fileName}).`
            : null}
        </p>
      </div>
      {state.status === 'error' ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {state.message} Nenhum arquivo foi gerado.
        </p>
      ) : null}
      <div className="mt-6 border-t pt-4">
        <h3 className="text-base font-semibold">Planilha (CSV)</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Uma tabela por arquivo, para abrir no Excel ou Google Planilhas. Textos que começam com =,
          +, - ou @ recebem um apóstrofo para não virarem fórmulas. Contém dados pessoais: guarde em
          local seguro.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs text-muted-foreground">
            Dados
            <select
              className="mt-1 block min-h-11 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              value={csvTable}
              onChange={(event) => setCsvTable(event.target.value)}
            >
              {Array.from(new Set(CSV_TABLES.map((t) => t.area))).map((area) => (
                <optgroup key={area} label={area}>
                  {CSV_TABLES.filter((t) => t.area === area).map((t) => (
                    <option key={t.table} value={t.table}>
                      {t.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            disabled={csvState.status === 'running'}
            onClick={() => void handleCsv()}
          >
            {csvState.status === 'running' ? 'Gerando…' : 'Baixar CSV'}
          </Button>
          <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
            {csvState.status === 'done' ? csvState.message : null}
          </p>
        </div>
        {csvState.status === 'error' ? (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {csvState.message} Nenhum arquivo foi gerado.
          </p>
        ) : null}
      </div>
    </section>
  );
}
