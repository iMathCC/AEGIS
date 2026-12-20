import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { ApiError, authApi } from '@/lib/api';
import type { MobileApprovalDto } from '@personal-os/shared';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium' }).format(date);
}

function statusLabel(status: MobileApprovalDto['status']): string {
  switch (status) {
    case 'pending':
      return 'Pendente';
    case 'approved':
      return 'Aprovada';
    case 'rejected':
      return 'Recusada';
    case 'consumed':
      return 'Utilizada';
    case 'expired':
      return 'Expirada';
  }
}

export function MobileApprovalPage() {
  const { id = '' } = useParams();
  const [approval, setApproval] = useState<MobileApprovalDto | null>(null);
  const [loading, setLoading] = useState(id.length > 0);
  const [error, setError] = useState<string | null>(id.length > 0 ? null : 'Solicitação inválida.');
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (id.length === 0) return;
    let cancelled = false;
    void authApi
      .approvalDetail(id)
      .then((result) => {
        if (!cancelled) setApproval(result);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            errorMessage(
              cause,
              'Não foi possível carregar a solicitação. Ela pode ter expirado ou este dispositivo não é confiável.',
            ),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function handleApprove(event: FormEvent) {
    event.preventDefault();
    if (approval === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await authApi.approveMobile(approval.id, code.trim());
      setApproval({ ...approval, status: 'approved' });
      setNotice('Acesso aprovado. O computador concluirá o login em instantes.');
    } catch (cause) {
      // Atualiza o estado real (expirada, já decidida) após falha de decisão.
      try {
        const fresh = await authApi.approvalDetail(approval.id);
        setApproval(fresh);
      } catch {
        // Mantém o erro original para o usuário.
      }
      setError(errorMessage(cause, 'Não foi possível aprovar a solicitação.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (approval === null) return;
    if (!window.confirm('Recusar esta tentativa de acesso ao Personal OS?')) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await authApi.rejectMobile(approval.id);
      setApproval({ ...approval, status: 'rejected' });
      setNotice('Acesso recusado. O computador não receberá sessão.');
    } catch (cause) {
      setError(errorMessage(cause, 'Não foi possível recusar a solicitação.'));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border bg-card p-6 text-sm text-muted-foreground">
        Carregando solicitação…
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <header>
        <p className="font-mono text-xs tracking-[0.1em] text-muted-foreground uppercase">
          Segurança
        </p>
        <h1 className="mt-2 font-display text-[28px] leading-tight font-bold text-balance">
          Tentativa de acesso ao Personal OS
        </h1>
      </header>

      {error !== null && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {notice !== null && (
        <p
          role="status"
          className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-primary"
        >
          {notice}
        </p>
      )}

      {approval !== null && (
        <section className="rounded-xl border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Dispositivo solicitante</dt>
              <dd className="font-medium text-foreground">{approval.requestingDevice}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-medium text-foreground">{statusLabel(approval.status)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Solicitado em</dt>
              <dd className="font-medium text-foreground">{formatDate(approval.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Expira em</dt>
              <dd className="font-medium text-foreground">{formatDate(approval.expiresAt)}</dd>
            </div>
          </dl>

          {approval.status === 'pending' ? (
            <form onSubmit={handleApprove} className="mt-6 space-y-4">
              <div className="rounded-lg border border-border bg-background p-4 text-center">
                <p className="text-xs text-muted-foreground">
                  Confira se este código é o mesmo exibido no computador
                </p>
                <p className="mt-2 font-mono text-3xl font-bold tracking-[0.3em] text-foreground">
                  {approval.userCode}
                </p>
              </div>
              <div>
                <label
                  className="block text-sm font-medium text-foreground"
                  htmlFor="approval-code"
                >
                  Digite o código exibido no computador
                </label>
                <input
                  id="approval-code"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm tracking-widest text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="\d{6}"
                  required
                />
              </div>
              <p className="text-sm text-muted-foreground">
                Ao aprovar, o computador solicitante receberá uma sessão autenticada. Se você não
                reconhece esta tentativa, recuse.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button type="submit" disabled={busy || code.length !== 6}>
                  {busy ? 'Aguarde…' : 'Aprovar acesso'}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void handleReject()}
                >
                  Recusar
                </Button>
              </div>
            </form>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground">
              Esta solicitação não está mais pendente. Volte ao computador e inicie o login
              novamente se necessário.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
