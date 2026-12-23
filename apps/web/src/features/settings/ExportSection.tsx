import { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { ApiError, authApi, exportApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { collectExport, exportFileName, type ExportProgress } from './export-data';

type State =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress | null }
  | { status: 'done'; fileName: string; rows: number; tables: number }
  | { status: 'error'; message: string };

function download(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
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
    </section>
  );
}
