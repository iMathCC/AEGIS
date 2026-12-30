import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { failureMessage, useLifeResource } from '@/features/life/shared-helpers';
import { connectorApi } from '@/lib/api';

/** Estado do conector e autorizações ativas, em Configurações. */
export function ConnectorSection({ timezone }: { readonly timezone: string }) {
  const resource = useLifeResource((signal) => connectorApi.status(signal), []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const data = resource.data;

  const when = (value: string) =>
    new Intl.DateTimeFormat('pt-BR', {
      timeZone: timezone,
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(value));

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="connector-title" className="rounded-xl border bg-card p-5 shadow-sm">
      <h2 id="connector-title" className="font-display text-xl font-semibold">
        Conector do Claude
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Registre por voz, texto ou foto conversando com o Claude. Ele não vê finanças nem saúde, e
        não apaga nada.
      </p>
      {resource.status === 'error' && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Conector indisponível. {resource.error}{' '}
          <button type="button" className="min-h-11 underline" onClick={resource.reload}>
            Tentar novamente
          </button>
        </p>
      )}
      {data !== null && !data.enabled && (
        <p className="mt-3 text-sm">O conector está desligado nesta instalação.</p>
      )}
      {data?.url != null && (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            No Claude, em Conectores, escolha adicionar um conector personalizado e cole este
            endereço:
          </p>
          <p className="rounded-md border border-border bg-background p-3 font-mono text-xs break-all">
            {data.url}
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await navigator.clipboard.writeText(data.url ?? '');
                setCopied(true);
              })
            }
          >
            Copiar endereço
          </Button>
          <span role="status" className="ml-3 text-xs text-muted-foreground">
            {copied ? 'Copiado.' : ''}
          </span>
        </div>
      )}
      {data !== null && data.grants.length > 0 && (
        <ul className="mt-4 divide-y divide-border" aria-label="Autorizações ativas">
          {data.grants.map((grant) => (
            <li key={grant.id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <p className="min-w-0">
                <span className="font-medium">{grant.clientName}</span> ·{' '}
                {grant.canWrite ? 'consulta e registra' : 'só consulta'}
                <span className="block text-xs text-muted-foreground">
                  Autorizado em {when(grant.createdAt)}
                  {grant.lastUsedAt === null
                    ? ' · ainda não usado'
                    : ` · usado por volta de ${when(grant.lastUsedAt)}`}
                </span>
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                aria-label={`Revogar ${grant.clientName}, autorizado em ${when(grant.createdAt)}`}
                onClick={() =>
                  void run(async () => {
                    await connectorApi.revoke(grant.id);
                    resource.reload();
                  })
                }
              >
                Revogar
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error !== null && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
