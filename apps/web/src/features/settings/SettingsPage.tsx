import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { isValidIanaTimezone } from '@personal-os/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, authApi } from '@/lib/api';
import { ErrorPanel, LoadingPanel } from '@/components/states';
import type { AccountSummary } from '@/features/auth/use-session';
import { useSessions } from '@/features/auth/use-sessions';
import { formatClock } from '@/features/dashboard/format';
import { Button } from '@/components/ui/button';
import type {
  MobileApprovalDto,
  PasskeyDto,
  RecoveryStatusDto,
  TrustedDeviceDto,
} from '@personal-os/shared';

interface SettingsPageProps {
  account: AccountSummary;
  onSignOut: (all: boolean) => Promise<void>;
  onAccountRefresh: () => void;
}

function safeTimezone(timezone: string): string {
  return isValidIanaTimezone(timezone) ? timezone : 'UTC';
}

function detailLabel(value: string | null, timezone: string): string {
  if (value === null) return 'Não registrado';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Não registrado';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: safeTimezone(timezone),
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.name === 'NotAllowedError') {
    return 'Operação cancelada ou não permitida pelo autenticador.';
  }
  return fallback;
}

export function SettingsPage({ account, onSignOut, onAccountRefresh }: SettingsPageProps) {
  const { state, reload, revoke } = useSessions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timezoneInvalid = !isValidIanaTimezone(account.user.timezone);
  const [timezoneDraft, setTimezoneDraft] = useState(account.user.timezone);
  const [prevTimezone, setPrevTimezone] = useState(account.user.timezone);
  const [timezoneBusy, setTimezoneBusy] = useState(false);
  const [timezoneNotice, setTimezoneNotice] = useState<string | null>(null);

  if (account.user.timezone !== prevTimezone) {
    setPrevTimezone(account.user.timezone);
    setTimezoneDraft(account.user.timezone);
  }

  const [passkeys, setPasskeys] = useState<PasskeyDto[] | null>(null);
  const [passkeysError, setPasskeysError] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<RecoveryStatusDto | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [reauthAt, setReauthAt] = useState<string | null>(null);
  const [sensitiveBusy, setSensitiveBusy] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState('Nova passkey');
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');
  const [rotation, setRotation] = useState<{
    rotationId: string;
    expiresAt: string;
    recoveryCodes: string[];
  } | null>(null);
  const [savedAck, setSavedAck] = useState(false);
  const [google, setGoogle] = useState<
    { email: string; linkedAt: string; lastLoginAt: string | null } | null | undefined
  >(undefined);
  const [devices, setDevices] = useState<TrustedDeviceDto[] | null>(null);
  const [devicesError, setDevicesError] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('Meu dispositivo');
  const [deviceConfirm, setDeviceConfirm] = useState(false);
  const [securityNotice, setSecurityNotice] = useState<string | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<MobileApprovalDto[] | null>(null);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);

  const loadSensitive = useCallback(async () => {
    setPasskeysError(null);
    setRecoveryError(null);
    setDevicesError(null);
    try {
      const [p, r, identity, trusted] = await Promise.all([
        authApi.passkeys(),
        authApi.recoveryStatus(),
        authApi.googleIdentity(),
        authApi.devices(),
      ]);
      setPasskeys(p);
      setRecovery(r);
      setGoogle(identity.google);
      setDevices(trusted);
    } catch (e) {
      const msg = errorMessage(e, 'Não foi possível carregar dados de segurança.');
      setPasskeysError(msg);
      setRecoveryError(msg);
      setDevicesError(msg);
    }
  }, []);

  const loadApprovals = useCallback(async () => {
    setApprovalsError(null);
    try {
      setPendingApprovals(await authApi.approvals());
    } catch (e) {
      setApprovalsError(
        errorMessage(
          e,
          'Não foi possível carregar aprovações pendentes. Este dispositivo pode não ser confiável.',
        ),
      );
    }
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento inicial de dados de segurança */
  useEffect(() => {
    void loadSensitive();
    void loadApprovals();
    const params = new URLSearchParams(window.location.search);
    if (params.get('google') === 'linked') {
      setSecurityNotice(
        'Conta Google vinculada. O próximo login poderá usar Google + aprovação móvel.',
      );
      window.history.replaceState({}, '', window.location.pathname);
    }
    const authError = params.get('auth_error');
    if (authError !== null) {
      setError('Não foi possível vincular a conta Google. Tente novamente.');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [loadSensitive, loadApprovals]);

  async function handleReauth(): Promise<void> {
    setSensitiveBusy(true);
    setError(null);
    try {
      const options = await authApi.reauthOptions();
      const credential = await startAuthentication({ optionsJSON: options.options });
      const result = await authApi.reauthVerify({ challengeId: options.challengeId, credential });
      setReauthAt(result.reauthenticatedAt);
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível reautenticar.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleAddPasskey(): Promise<void> {
    if (newPasskeyName.trim().length === 0) {
      setError('Informe um nome para a passkey.');
      return;
    }
    setSensitiveBusy(true);
    setError(null);
    try {
      const options = await authApi.passkeyAddOptions();
      const credential = await startRegistration({ optionsJSON: options.options });
      await authApi.passkeyAddVerify({
        challengeId: options.challengeId,
        credential,
        passkeyName: newPasskeyName.trim(),
      });
      setNewPasskeyName('Nova passkey');
      await loadSensitive();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível adicionar a passkey.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRename(passkeyId: string): Promise<void> {
    if (renameName.trim().length === 0) return;
    setSensitiveBusy(true);
    setError(null);
    try {
      await authApi.passkeyRename(passkeyId, renameName.trim());
      setRenameId(null);
      setRenameName('');
      await loadSensitive();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível renomear a passkey.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRemove(passkeyId: string): Promise<void> {
    if (!window.confirm('Remover esta passkey? Você precisará de outra passkey para entrar.'))
      return;
    setSensitiveBusy(true);
    setError(null);
    try {
      await authApi.passkeyRemove(passkeyId);
      await loadSensitive();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível remover a passkey.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRecoveryPrepare(): Promise<void> {
    setSensitiveBusy(true);
    setError(null);
    setSavedAck(false);
    try {
      const result = await authApi.recoveryRegeneratePrepare();
      setRotation(result);
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível preparar a regeneração de códigos.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRecoveryConfirm(): Promise<void> {
    if (!rotation) return;
    if (!savedAck) {
      setError('Confirme que salvou os novos códigos antes de concluir.');
      return;
    }
    setSensitiveBusy(true);
    setError(null);
    try {
      await authApi.recoveryRegenerateConfirm({ rotationId: rotation.rotationId, saved: true });
      setRotation(null);
      setSavedAck(false);
      await loadSensitive();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível confirmar a regeneração.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRecoveryCancel(): Promise<void> {
    if (!rotation) return;
    setSensitiveBusy(true);
    setError(null);
    try {
      await authApi.recoveryRegenerateCancel(rotation.rotationId);
      setRotation(null);
      setSavedAck(false);
      await loadSensitive();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível cancelar a regeneração.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleLinkGoogle(): Promise<void> {
    setSensitiveBusy(true);
    setError(null);
    try {
      const result = await authApi.googleStart('link', 'desktop');
      window.location.assign(result.authorizationUrl);
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível iniciar o vínculo com Google.'));
      setSensitiveBusy(false);
    }
  }

  async function handleRegisterDevice(): Promise<void> {
    const name = deviceName.trim();
    if (name.length === 0) {
      setError('Informe um nome para o dispositivo.');
      return;
    }
    if (!deviceConfirm) {
      setError('Confirme explicitamente que este dispositivo é confiável.');
      return;
    }
    setSensitiveBusy(true);
    setError(null);
    setSecurityNotice(null);
    try {
      setDevices(await authApi.registerDevice(name));
      setDeviceConfirm(false);
      setSecurityNotice('Dispositivo confiável registrado.');
      void loadApprovals();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível registrar o dispositivo.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRevokeDevice(id: string, current: boolean): Promise<void> {
    const warning = current
      ? 'Revogar este dispositivo confiável? Ele deixará de aprovar acessos em computadores.'
      : 'Revogar este dispositivo confiável?';
    if (!window.confirm(warning)) return;
    setSensitiveBusy(true);
    setError(null);
    setSecurityNotice(null);
    try {
      await authApi.revokeDevice(id);
      setDevices(await authApi.devices());
      setSecurityNotice('Dispositivo confiável revogado.');
      void loadApprovals();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível revogar o dispositivo.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleRevokeOtherSessions(): Promise<void> {
    if (!window.confirm('Encerrar todas as outras sessões ativas?')) return;
    setSensitiveBusy(true);
    setError(null);
    setSecurityNotice(null);
    try {
      const result = await authApi.revokeOtherSessions();
      setSecurityNotice(
        result.revokedCount === 0
          ? 'Nenhuma outra sessão ativa.'
          : `${result.revokedCount} outra(s) sessão(ões) encerrada(s).`,
      );
      reload();
      onAccountRefresh();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível encerrar as outras sessões.'));
    } finally {
      setSensitiveBusy(false);
    }
  }

  async function handleTimezoneSave(): Promise<void> {
    const next = timezoneDraft.trim();
    if (!isValidIanaTimezone(next)) {
      setError('Informe um fuso horário IANA válido, por exemplo America/Sao_Paulo (sem acento).');
      return;
    }
    setTimezoneBusy(true);
    setError(null);
    setTimezoneNotice(null);
    try {
      await authApi.updateProfile({ timezone: next });
      setTimezoneNotice('Fuso horário atualizado.');
      onAccountRefresh();
    } catch (e) {
      setError(errorMessage(e, 'Não foi possível atualizar o fuso horário.'));
    } finally {
      setTimezoneBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="font-mono text-xs tracking-[0.1em] text-muted-foreground uppercase">
          Sistema
        </p>
        <h1 className="mt-2 font-display text-[28px] leading-tight font-bold text-balance">
          Configurações
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-pretty text-muted-foreground">
          Conta local, passkeys, recuperação e sessões. Ações sensíveis exigem reautenticação
          recente.
        </p>
      </header>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {timezoneNotice ? (
        <p role="status" className="text-sm text-primary">
          {timezoneNotice}
        </p>
      ) : null}
      {timezoneInvalid ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
        >
          <p className="font-medium text-destructive">Fuso horário inválido na configuração</p>
          <p className="mt-1 text-muted-foreground">
            O valor salvo (<span className="font-mono">{account.user.timezone}</span>) não é um
            identificador IANA válido. Corrija para um valor como{' '}
            <span className="font-mono">America/Sao_Paulo</span> (sem acento) para restaurar a
            formatação de datas.
          </p>
        </div>
      ) : null}

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold">Conta</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Nome</dt>
            <dd className="font-medium">{account.user.displayName}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Fuso horário</dt>
            <dd className="font-medium">
              <span className={timezoneInvalid ? 'text-destructive' : undefined}>
                {account.user.timezone}
              </span>
            </dd>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <label className="flex-1 text-sm">
                <span className="sr-only">Corrigir fuso horário IANA</span>
                <input
                  className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  value={timezoneDraft}
                  onChange={(e) => setTimezoneDraft(e.target.value)}
                  placeholder="America/Sao_Paulo"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <Button
                variant="outline"
                disabled={timezoneBusy}
                onClick={() => void handleTimezoneSave()}
              >
                {timezoneBusy ? 'Salvando…' : 'Salvar fuso horário'}
              </Button>
            </div>
          </div>
          <div>
            <dt className="text-muted-foreground">Passkeys</dt>
            <dd className="font-medium">{account.counts.passkeys}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Sessões ativas</dt>
            <dd className="font-medium">{account.counts.activeSessions}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSignOut(false);
              } catch (e) {
                setError(errorMessage(e, 'Não foi possível encerrar a sessão.'));
              } finally {
                setBusy(false);
              }
            }}
          >
            Sair desta sessão
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onSignOut(true);
              } catch (e) {
                setError(errorMessage(e, 'Não foi possível encerrar as sessões.'));
              } finally {
                setBusy(false);
              }
            }}
          >
            Sair de todas
          </Button>
        </div>
      </section>

      {securityNotice ? (
        <p role="status" className="text-sm text-primary">
          {securityNotice}
        </p>
      ) : null}

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold">Conta Google</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A identidade Google é vinculada à conta atual por ação autenticada e reautenticação
          recente. O Personal OS não armazena sua senha Google.
        </p>
        {google === undefined ? (
          <p className="mt-4 text-sm text-muted-foreground">Carregando identidade Google…</p>
        ) : google === null ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">Nenhuma conta Google vinculada.</p>
            <Button
              variant="outline"
              disabled={sensitiveBusy}
              onClick={() => void handleLinkGoogle()}
            >
              Vincular conta Google
            </Button>
          </div>
        ) : (
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">E-mail verificado</dt>
              <dd className="font-medium text-foreground">{google.email}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Vinculada em</dt>
              <dd className="font-medium text-foreground">
                {detailLabel(google.linkedAt, account.user.timezone)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Último login Google</dt>
              <dd className="font-medium text-foreground">
                {detailLabel(google.lastLoginAt, account.user.timezone)}
              </dd>
            </div>
          </dl>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Segurança sensível</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Reautentique-se antes de adicionar, renomear ou remover passkeys, ou regenerar códigos
              de recuperação.
            </p>
            {reauthAt ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Última reautenticação: {detailLabel(reauthAt, account.user.timezone)}
              </p>
            ) : null}
          </div>
          <Button variant="outline" disabled={sensitiveBusy} onClick={() => void handleReauth()}>
            {sensitiveBusy ? 'Aguarde…' : 'Reautenticar'}
          </Button>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold">Passkeys</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Gerencie passkeys deste dispositivo ou de outros autenticadores compatíveis. Não é
          possível remover a última passkey sem códigos de recuperação disponíveis.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <label className="flex-1 text-sm">
            <span className="text-muted-foreground">Nome da nova passkey</span>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
              value={newPasskeyName}
              onChange={(e) => setNewPasskeyName(e.target.value)}
              maxLength={60}
            />
          </label>
          <div className="flex items-end">
            <Button disabled={sensitiveBusy} onClick={() => void handleAddPasskey()}>
              Adicionar passkey
            </Button>
          </div>
        </div>
        {passkeysError ? <p className="mt-3 text-sm text-destructive">{passkeysError}</p> : null}
        {passkeys === null ? (
          <p className="mt-4 text-sm text-muted-foreground">Carregando passkeys…</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {passkeys.map((pk) => (
              <li key={pk.id} className="rounded-lg border px-4 py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{pk.name}</p>
                    <p className="text-muted-foreground">
                      Criada: {detailLabel(pk.createdAt, account.user.timezone)}
                    </p>
                    <p className="text-muted-foreground">
                      Último uso: {detailLabel(pk.lastUsedAt, account.user.timezone)}
                    </p>
                    {pk.transports.length > 0 ? (
                      <p className="text-muted-foreground">
                        Transportes: {pk.transports.join(', ')}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={sensitiveBusy}
                      onClick={() => {
                        setRenameId(pk.id);
                        setRenameName(pk.name);
                      }}
                    >
                      Renomear
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={sensitiveBusy}
                      onClick={() => void handleRemove(pk.id)}
                    >
                      Remover
                    </Button>
                  </div>
                </div>
                {renameId === pk.id ? (
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      className="min-h-11 flex-1 rounded-lg border border-input bg-background px-3 text-sm"
                      value={renameName}
                      onChange={(e) => setRenameName(e.target.value)}
                      maxLength={60}
                    />
                    <Button
                      size="sm"
                      disabled={sensitiveBusy}
                      onClick={() => void handleRename(pk.id)}
                    >
                      Salvar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={sensitiveBusy}
                      onClick={() => {
                        setRenameId(null);
                        setRenameName('');
                      }}
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold">Códigos de recuperação</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Códigos de recuperação permitem registrar uma nova passkey se você perder acesso.
          Regenerar substitui os códigos atuais após confirmação explícita.
        </p>
        {recoveryError ? <p className="mt-3 text-sm text-destructive">{recoveryError}</p> : null}
        {recovery ? (
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Códigos disponíveis</dt>
              <dd className="font-medium">
                {recovery.unusedCodes} de {recovery.totalCodes}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Códigos usados</dt>
              <dd className="font-medium">{recovery.usedCodes}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Rotação pendente</dt>
              <dd className="font-medium">{recovery.hasPendingRotation ? 'Sim' : 'Não'}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Expira em</dt>
              <dd className="font-medium">
                {detailLabel(recovery.pendingRotationExpiresAt, account.user.timezone)}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">Carregando status de recuperação…</p>
        )}

        {!rotation ? (
          <div className="mt-4">
            <Button
              variant="outline"
              disabled={sensitiveBusy}
              onClick={() => void handleRecoveryPrepare()}
            >
              Regenerar códigos de recuperação
            </Button>
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-warning/40 bg-warning/5 p-4">
            <p className="text-sm font-medium text-foreground">
              Novos códigos gerados — salve-os antes de confirmar
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Esses códigos não serão mostrados novamente. Expiram em{' '}
              {detailLabel(rotation.expiresAt, account.user.timezone)} se não confirmados.
            </p>
            <ul className="mt-3 grid gap-1 font-mono text-sm sm:grid-cols-2">
              {rotation.recoveryCodes.map((code) => (
                <li key={code} className="rounded bg-background px-2 py-1">
                  {code}
                </li>
              ))}
            </ul>
            <label className="mt-4 flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={savedAck}
                onChange={(e) => setSavedAck(e.target.checked)}
              />
              <span>
                Salvei os novos códigos em local seguro. Entendo que os códigos anteriores serão
                substituídos.
              </span>
            </label>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                disabled={sensitiveBusy || !savedAck}
                onClick={() => void handleRecoveryConfirm()}
              >
                Confirmar regeneração
              </Button>
              <Button
                variant="ghost"
                disabled={sensitiveBusy}
                onClick={() => void handleRecoveryCancel()}
              >
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="font-display text-xl font-semibold">Dispositivos confiáveis</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Um dispositivo confiável pode aprovar logins em computadores. Revogue dispositivos
          perdidos ou desconhecidos.
        </p>
        {devicesError ? <p className="mt-3 text-sm text-destructive">{devicesError}</p> : null}
        {devices === null ? (
          <p className="mt-4 text-sm text-muted-foreground">Carregando dispositivos…</p>
        ) : devices.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Nenhum dispositivo confiável registrado.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {devices.map((device) => (
              <li
                key={device.id}
                className="flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {device.name}
                    {device.current ? (
                      <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">
                        atual
                      </span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground">{device.userAgent}</p>
                  <p className="text-muted-foreground">
                    Confiável desde {detailLabel(device.trustedAt, account.user.timezone)} · visto{' '}
                    {detailLabel(device.lastSeenAt, account.user.timezone)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={sensitiveBusy}
                  onClick={() => void handleRevokeDevice(device.id, device.current)}
                >
                  Revogar
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-5 space-y-3 rounded-lg border border-dashed p-4">
          <label className="block text-sm">
            <span className="text-muted-foreground">Nome deste dispositivo</span>
            <input
              className="mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              maxLength={80}
            />
          </label>
          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="mt-1"
              checked={deviceConfirm}
              onChange={(e) => setDeviceConfirm(e.target.checked)}
            />
            <span>Confirmo que este é um dispositivo pessoal e confiável.</span>
          </label>
          <Button
            variant="outline"
            disabled={sensitiveBusy || !deviceConfirm}
            onClick={() => void handleRegisterDevice()}
          >
            Registrar este dispositivo como confiável
          </Button>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Aprovações pendentes</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tentativas de login em computadores aguardando sua decisão neste dispositivo
              confiável.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void loadApprovals();
            }}
          >
            Atualizar
          </Button>
        </div>
        {approvalsError ? (
          <p className="mt-3 text-sm text-muted-foreground">{approvalsError}</p>
        ) : pendingApprovals === null ? (
          <p className="mt-4 text-sm text-muted-foreground">Carregando aprovações…</p>
        ) : pendingApprovals.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">Nenhuma aprovação pendente.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {pendingApprovals.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">{item.requestingDevice}</p>
                  <p className="text-muted-foreground">
                    Expira em {detailLabel(item.expiresAt, account.user.timezone)}
                  </p>
                </div>
                <Link
                  to={`/approval/${encodeURIComponent(item.id)}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm text-foreground hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Revisar
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">Sessões</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Dispositivos e navegadores com sessão ativa.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={reload}>
              Atualizar
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={sensitiveBusy}
              onClick={() => void handleRevokeOtherSessions()}
            >
              Encerrar outras sessões
            </Button>
          </div>
        </div>

        {state.status === 'loading' ? (
          <div className="mt-4">
            <LoadingPanel label="Carregando sessões..." />
          </div>
        ) : null}
        {state.status === 'error' ? (
          <div className="mt-4">
            <ErrorPanel title="Erro ao carregar sessões" message={state.message} onRetry={reload} />
          </div>
        ) : null}
        {state.status === 'ready' ? (
          <ul className="mt-4 space-y-3">
            {state.sessions.map((session) => (
              <li
                key={session.id}
                className="flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-foreground">
                    {session.userAgent}
                    {session.current ? (
                      <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">
                        atual
                      </span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground">
                    Última atividade {formatClock(session.lastSeenAt, account.user.timezone)} ·
                    expira {detailLabel(session.expiresAt, account.user.timezone)}
                  </p>
                </div>
                {!session.current ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await revoke(session.id);
                      } catch (e) {
                        setError(errorMessage(e, 'Não foi possível revogar a sessão.'));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Revogar
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}
