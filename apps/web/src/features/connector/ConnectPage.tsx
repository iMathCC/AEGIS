import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { connectorAuthorizationSchema } from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { failureMessage } from '@/features/life/shared-helpers';
import { ACTION_CLASS } from '@/features/today/styles';
import { connectorApi } from '@/lib/api';
import { withRecentPasskey } from './confirm-passkey';

const FIELDS = [
  'response_type',
  'client_id',
  'redirect_uri',
  'code_challenge',
  'code_challenge_method',
  'state',
  'resource',
] as const;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'endereço inválido';
  }
}

/** Consentimento: o Claude abre esta tela; só o dono, com passkey, autoriza. */
export function ConnectPage() {
  const [params] = useSearchParams();
  const [allowWrite, setAllowWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = connectorAuthorizationSchema.safeParse({
    ...Object.fromEntries(
      FIELDS.flatMap((field) => {
        const value = params.get(field);
        return value === null ? [] : [[field, value]];
      }),
    ),
    allowWrite,
  });

  async function authorize() {
    if (!request.success) return;
    setBusy(true);
    setError(null);
    try {
      const { redirectTo } = await withRecentPasskey(() => connectorApi.authorize(request.data));
      window.location.assign(redirectTo);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === 'NotAllowedError'
          ? 'Confirmação cancelada. Nada foi autorizado.'
          : failureMessage(cause),
      );
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="connect-title"
      className="mx-auto max-w-xl space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <h2 id="connect-title" className="text-xl font-semibold">
        Conectar o Claude ao AEGIS
      </h2>
      {!request.success ? (
        <>
          <p role="alert" className="text-sm">
            Este pedido de conexão está incompleto ou não é reconhecido. Nada foi autorizado. Comece
            de novo pelo Claude.
          </p>
          <Link className={ACTION_CLASS} to="/configuracoes">
            Abrir configurações
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm">
            Depois de autorizar, você volta para{' '}
            <strong>{hostOf(request.data.redirect_uri)}</strong>. Só continue se foi você quem
            começou esta conexão.
          </p>
          <div className="text-sm">
            <p className="font-medium">O Claude vai poder:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>ver hábitos, metas, tarefas com prazo, matérias e livros;</li>
              {allowWrite && (
                <li>registrar hábitos, estudo, treino, leitura, tarefas e provas de resultado.</li>
              )}
            </ul>
            <p className="mt-3 font-medium">Nunca vai poder:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>ver finanças, saúde, carreira ou observações;</li>
              <li>apagar registros, exportar dados ou mexer na sua conta.</li>
            </ul>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={allowWrite}
              onChange={(event) => setAllowWrite(event.target.checked)}
            />
            Permitir registrar, além de consultar
          </label>
          <p className="text-xs text-muted-foreground">
            O que o Claude consultar passa pelos servidores da Anthropic. Você pode revogar o acesso
            em Configurações.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => void authorize()}>
              {busy ? 'Autorizando…' : 'Autorizar com passkey'}
            </Button>
            <Link className={ACTION_CLASS} to="/">
              Cancelar
            </Link>
          </div>
        </>
      )}
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
