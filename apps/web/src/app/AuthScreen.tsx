import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { renderSVG } from 'uqr';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { ApiError, authApi } from '@/lib/api';

type Stage =
  | 'login'
  | 'google-approval'
  | 'email-code'
  | 'setup'
  | 'recovery'
  | 'recovery-register'
  | 'recovery-codes';

interface AuthScreenProps {
  onAuthenticated: () => Promise<void>;
}

interface PendingApproval {
  requestId: string;
  pollToken: string;
  userCode: string;
  expiresAt: string;
  approvalUrl: string;
}

interface EmailChallenge {
  challengeId: string;
  email: string;
  expiresAt: string;
}

const INPUT_CLASS =
  'mt-1.5 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring';
const LABEL_CLASS = 'block text-sm font-medium text-foreground';
const POLL_INTERVAL_MS = 2500;

function message(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.name === 'NotAllowedError') {
    return 'Operação cancelada ou não permitida pelo autenticador.';
  }
  return 'Não foi possível concluir a operação. Tente novamente.';
}

function authErrorMessage(code: string): string {
  switch (code) {
    case 'google_denied':
      return 'O acesso pelo Google foi cancelado.';
    case 'google_expired':
      return 'A autenticação com Google expirou. Tente novamente.';
    case 'google_link_required':
      return 'Esta conta Google ainda não está vinculada. Entre com sua passkey e vincule em Configurações.';
    case 'google_link_conflict':
      return 'Esta identidade Google já está vinculada a outra conta.';
    case 'google_session_mismatch':
      return 'A sessão usada para vincular o Google não corresponde à conta atual.';
    case 'google_unavailable':
      return 'O login com Google não está configurado neste ambiente. Use a passkey ou a recuperação.';
    case 'activation_required':
      return 'Nenhuma conta existe. Conclua o primeiro acesso com o token de setup.';
    default:
      return 'Não foi possível concluir o login com Google. Tente novamente.';
  }
}

function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [stage, setStage] = useState<Stage>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const authError = new URLSearchParams(window.location.search).get('auth_error');
    return authError === null ? null : authErrorMessage(authError);
  });
  const [notice, setNotice] = useState<string | null>(null);

  const [setupToken, setSetupToken] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo',
  );
  const [passkeyName, setPasskeyName] = useState('Passkey principal');

  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [codesConfirmed, setCodesConfirmed] = useState(false);

  const [approval, setApproval] = useState<PendingApproval | null>(null);
  const [emailChallenge, setEmailChallenge] = useState<EmailChallenge | null>(null);
  const [emailCode, setEmailCode] = useState('');
  const [trustDevice, setTrustDevice] = useState(false);
  const googleCompletionStarted = useRef(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  // Conclui o retorno do Google (cookie de ticket de curta duração) uma única vez.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth_error') !== null) {
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }
    if (params.get('auth') !== 'google_ready' || googleCompletionStarted.current) {
      return;
    }
    googleCompletionStarted.current = true;
    window.history.replaceState({}, '', window.location.pathname);
    let cancelled = false;
    // Agenda a chamada fora do corpo síncrono do efeito para evitar renders em cascata.
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      setBusy(true);
      try {
        const result = await authApi.googleComplete();
        if (cancelled) return;
        if (result.status === 'authenticated') {
          await onAuthenticated();
          return;
        }
        if (result.status === 'approval_required' && result.approval !== undefined) {
          setApproval(result.approval);
          setStage('google-approval');
          setNotice('Aguardando aprovação explícita no celular confiável.');
          return;
        }
        if (result.status === 'email_required' && result.email !== undefined) {
          setEmailChallenge(result.email);
          setStage('email-code');
          setNotice(`Código enviado para ${result.email.email}.`);
          return;
        }
        if (result.status === 'link_required') {
          setError(authErrorMessage('google_link_required'));
          return;
        }
        setError(authErrorMessage('activation_required'));
      } catch (cause) {
        if (!cancelled) setError(message(cause));
      } finally {
        if (!cancelled) setBusy(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [onAuthenticated]);

  // Polling limitado e com expiração natural da solicitação de aprovação.
  useEffect(() => {
    if (stage !== 'google-approval' || approval === null) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let networkFailures = 0;

    const poll = async () => {
      try {
        const result = await authApi.approvalPoll(approval.requestId, approval.pollToken);
        if (cancelled) return;
        networkFailures = 0;
        if (result.status === 'approved') {
          setApproval(null);
          setError(null);
          await onAuthenticated();
          return;
        }
        if (result.status === 'rejected') {
          setApproval(null);
          setStage('login');
          setError('A aprovação foi recusada no celular.');
          return;
        }
        if (result.status === 'expired' || result.status === 'consumed') {
          setApproval(null);
          setStage('login');
          setError(
            result.status === 'expired'
              ? 'A solicitação de aprovação expirou. Inicie o login novamente.'
              : 'Esta solicitação já foi utilizada. Inicie o login novamente.',
          );
          return;
        }
        timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
      } catch (cause) {
        if (cancelled) return;
        if (cause instanceof ApiError) {
          setApproval(null);
          setStage('login');
          setError(message(cause));
          return;
        }
        networkFailures += 1;
        if (networkFailures <= 3) {
          timer = setTimeout(() => void poll(), POLL_INTERVAL_MS * 2);
        } else {
          setApproval(null);
          setStage('login');
          setError(
            'Não foi possível consultar a aprovação. Verifique a conexão e tente novamente.',
          );
        }
      }
    };

    timer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [approval, onAuthenticated, stage]);

  function handleGoogleLogin() {
    void run(async () => {
      const result = await authApi.googleStart('login', isMobileDevice() ? 'mobile' : 'desktop');
      window.location.assign(result.authorizationUrl);
    });
  }

  function handleEmailCode(event: FormEvent) {
    event.preventDefault();
    if (emailChallenge === null) return;
    void run(async () => {
      await authApi.emailVerify({
        challengeId: emailChallenge.challengeId,
        code: emailCode.trim(),
        trustDevice,
      });
      await onAuthenticated();
    });
  }

  function handleEmailResend() {
    if (emailChallenge === null) return;
    void run(async () => {
      const result = await authApi.emailResend(emailChallenge.challengeId);
      setEmailChallenge({ ...emailChallenge, expiresAt: result.expiresAt });
      setEmailCode('');
      setNotice('Novo código enviado. O código anterior deixou de valer.');
    });
  }

  function handleSetup(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const options = await authApi.setupOptions(setupToken);
      const credential = await startRegistration({ optionsJSON: options.options });
      const result = await authApi.setupVerify({
        setupToken,
        challengeId: options.challengeId,
        credential,
        displayName,
        timezone,
        passkeyName,
      });
      setCodes(result.recoveryCodes);
      setCodesConfirmed(false);
      setStage('recovery-codes');
    });
  }

  function handleLogin(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const options = await authApi.loginOptions();
      const credential = await startAuthentication({ optionsJSON: options.options });
      await authApi.loginVerify({ challengeId: options.challengeId, credential });
      await onAuthenticated();
    });
  }

  function handleRecovery(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const result = await authApi.recoveryVerify(recoveryCode);
      setRecoveryToken(result.recoveryToken);
      setStage('recovery-register');
      setNotice(
        'Sessões encerradas e dispositivos confiáveis invalidados. Cadastre uma nova passkey para continuar.',
      );
    });
  }

  function handleRecoveryRegister(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const options = await authApi.recoveryRegisterOptions(recoveryToken);
      const credential = await startRegistration({ optionsJSON: options.options });
      await authApi.recoveryRegisterVerify({
        recoveryToken,
        challengeId: options.challengeId,
        credential,
        passkeyName,
      });
      setRecoveryToken('');
      setRecoveryCode('');
      setStage('login');
      setNotice('Passkey cadastrada. Entre normalmente.');
    });
  }

  const qrSvg =
    approval === null
      ? null
      : renderSVG(approval.approvalUrl, {
          pixelSize: 6,
          whiteColor: '#ffffff',
          blackColor: '#000000',
        });

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 py-10">
      <div className="w-full max-w-lg">
        <header className="mb-8 flex items-center gap-3">
          <div
            aria-hidden="true"
            className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/25"
          >
            <Icon name="shield" size={22} />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-foreground">Personal OS</p>
            <p className="text-xs text-muted-foreground">Acesso seguro à sua conta</p>
          </div>
        </header>

        <section className="rounded-2xl border border-border bg-card p-6 shadow-none sm:p-8">
          {error !== null && (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          {notice !== null && (
            <p
              role="status"
              className="mb-4 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm text-primary"
            >
              {notice}
            </p>
          )}

          {stage === 'login' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  Bem-vindo de volta
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Continue com sua conta Google. O Personal OS não vê nem armazena sua senha: quem
                  autentica a identidade é o Google.
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  No computador, será necessária uma aprovação explícita no celular confiável. No
                  celular, será enviado um código temporário ao seu e-mail verificado.
                </p>
              </div>
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={busy}
                onClick={handleGoogleLogin}
              >
                {busy ? 'Aguarde…' : 'Continuar com Google'}
              </Button>
              <form onSubmit={handleLogin} className="space-y-3">
                <p className="text-center text-xs text-muted-foreground">
                  Alternativa enquanto o Google não está disponível
                </p>
                <Button type="submit" variant="outline" className="min-h-11 w-full" disabled={busy}>
                  {busy ? 'Aguarde…' : 'Entrar com passkey'}
                </Button>
              </form>
              <div className="grid gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => setStage('setup')}
                >
                  Primeiro acesso
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => setStage('recovery')}
                >
                  Recuperar acesso
                </Button>
              </div>
            </div>
          )}

          {stage === 'google-approval' && approval !== null && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  Aprovação necessária
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Abra o Personal OS no celular confiável, confira o código abaixo e aprove a
                  solicitação. A sessão neste computador só será criada depois da aprovação.
                </p>
              </div>
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-background p-4">
                {qrSvg !== null && (
                  <img
                    src={`data:image/svg+xml,${encodeURIComponent(qrSvg)}`}
                    alt="QR Code para abrir a aprovação no celular confiável"
                    className="size-56"
                  />
                )}
                <p className="text-xs text-muted-foreground">
                  Ou abra Configurações → Aprovações no celular
                </p>
                <p className="font-mono text-3xl font-bold tracking-[0.3em] text-foreground">
                  {approval.userCode}
                </p>
                <p className="text-xs text-muted-foreground">Código de comparação</p>
              </div>
              <p className="text-sm text-muted-foreground" role="status">
                Aguardando aprovação explícita no celular… A solicitação expira em poucos minutos.
              </p>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => {
                  setApproval(null);
                  setError(null);
                  setNotice(null);
                  setStage('login');
                }}
              >
                Cancelar e voltar
              </Button>
            </div>
          )}

          {stage === 'email-code' && emailChallenge !== null && (
            <form onSubmit={handleEmailCode} className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  Confirme seu e-mail
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Enviamos um código temporário para{' '}
                  <span className="font-medium text-foreground">{emailChallenge.email}</span>. Ele é
                  de uso único e expira em minutos.
                </p>
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="email-code">
                  Código de 6 dígitos
                </label>
                <input
                  id="email-code"
                  className={`${INPUT_CLASS} font-mono tracking-widest`}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  required
                />
              </div>
              <label className="flex items-start gap-3 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="mt-1 size-5 accent-primary"
                  checked={trustDevice}
                  onChange={(e) => setTrustDevice(e.target.checked)}
                />
                <span>Confiar neste dispositivo para aprovar acessos futuros em computadores</span>
              </label>
              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? 'Validando…' : 'Confirmar código'}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full"
                disabled={busy}
                onClick={handleEmailResend}
              >
                Reenviar código
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => {
                  setEmailChallenge(null);
                  setEmailCode('');
                  setTrustDevice(false);
                  setError(null);
                  setNotice(null);
                  setStage('login');
                }}
              >
                Voltar
              </Button>
            </form>
          )}

          {stage === 'setup' && (
            <form onSubmit={handleSetup} className="space-y-4">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">Criar conta</h1>
              <p className="text-sm text-muted-foreground">Somente uma conta pode ser criada.</p>
              <div>
                <label className={LABEL_CLASS} htmlFor="setup-token">
                  Token de setup
                </label>
                <input
                  id="setup-token"
                  className={INPUT_CLASS}
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  required
                  autoComplete="off"
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="display-name">
                  Nome de exibição
                </label>
                <input
                  id="display-name"
                  className={INPUT_CLASS}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  maxLength={100}
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="timezone">
                  Fuso horário
                </label>
                <input
                  id="timezone"
                  className={INPUT_CLASS}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className={LABEL_CLASS} htmlFor="passkey-name">
                  Nome da passkey
                </label>
                <input
                  id="passkey-name"
                  className={INPUT_CLASS}
                  value={passkeyName}
                  onChange={(e) => setPasskeyName(e.target.value)}
                  required
                  maxLength={60}
                />
              </div>
              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? 'Criando…' : 'Criar passkey'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => setStage('login')}
              >
                Voltar
              </Button>
            </form>
          )}

          {stage === 'recovery' && (
            <form onSubmit={handleRecovery} className="space-y-5">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                Recuperar acesso
              </h1>
              <p className="text-sm text-muted-foreground">
                Use um código de recuperação nunca usado. Todas as sessões serão encerradas.
              </p>
              <div>
                <label className={LABEL_CLASS} htmlFor="recovery-code">
                  Código de recuperação
                </label>
                <input
                  id="recovery-code"
                  className={`${INPUT_CLASS} font-mono`}
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  required
                  autoComplete="off"
                  spellCheck={false}
                />
              </div>
              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? 'Validando…' : 'Validar código'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 w-full"
                onClick={() => setStage('login')}
              >
                Voltar
              </Button>
            </form>
          )}

          {stage === 'recovery-register' && (
            <form onSubmit={handleRecoveryRegister} className="space-y-5">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                Nova passkey
              </h1>
              <p className="text-sm text-muted-foreground">
                O token de recuperação expira em 10 minutos.
              </p>
              <div>
                <label className={LABEL_CLASS} htmlFor="recovery-passkey-name">
                  Nome da nova passkey
                </label>
                <input
                  id="recovery-passkey-name"
                  className={INPUT_CLASS}
                  value={passkeyName}
                  onChange={(e) => setPasskeyName(e.target.value)}
                  required
                  maxLength={60}
                />
              </div>
              <Button type="submit" className="min-h-11 w-full" disabled={busy}>
                {busy ? 'Cadastrando…' : 'Cadastrar passkey'}
              </Button>
            </form>
          )}

          {stage === 'recovery-codes' && (
            <div className="space-y-5">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                Guarde seus códigos
              </h1>
              <p className="text-sm text-muted-foreground">
                Esta é a única vez em que eles serão exibidos.
              </p>
              <ol className="grid gap-1 rounded-lg bg-muted p-4 font-mono text-sm text-primary sm:grid-cols-2">
                {codes.map((code) => (
                  <li key={code} className="py-1">
                    {code}
                  </li>
                ))}
              </ol>
              <label className="flex min-h-11 items-center gap-3 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="size-5 accent-primary"
                  checked={codesConfirmed}
                  onChange={(e) => setCodesConfirmed(e.target.checked)}
                />
                Guardei os 10 códigos em local seguro
              </label>
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={!codesConfirmed || busy}
                onClick={() =>
                  void run(async () => {
                    await onAuthenticated();
                  })
                }
              >
                Continuar
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
