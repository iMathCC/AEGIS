import { BrowserRouter } from 'react-router';
import { connectionHint } from '@/lib/connection';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icons';
import { AuthScreen } from './AuthScreen';
import { AppShell } from './AppShell';
import { AppRoutes } from './routes';
import { PwaUpdatePrompt } from '@/components/pwa/PwaUpdatePrompt';
import { useSession, type SessionController } from '@/features/auth/use-session';

function BootScreen({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-sm text-muted-foreground">
      <span className="flex items-center gap-2" role="status">
        <Icon name="shield" size={18} className="text-primary" />
        {label}
      </span>
    </div>
  );
}

interface BootErrorProps {
  message: string;
  onRetry: () => void;
}

function BootError({ message, onRetry }: BootErrorProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-5">
      <div
        className="w-full max-w-md rounded-xl border border-destructive/40 bg-card p-6"
        role="alert"
      >
        <h1 className="text-base font-semibold text-destructive">Não foi possível iniciar</h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {connectionHint({ online: navigator.onLine, host: window.location.host })}
        </p>
        <Button type="button" className="mt-4 min-h-11" onClick={onRetry}>
          Tentar novamente
        </Button>
      </div>
    </div>
  );
}

function SessionScreen({ session }: { session: SessionController }) {
  const state = session.state;

  if (state.status === 'loading') {
    return <BootScreen label="Verificando sessão…" />;
  }

  if (state.status === 'error') {
    return <BootError message={state.message} onRetry={() => void session.refresh()} />;
  }

  if (state.status === 'anonymous') {
    return <AuthScreen onAuthenticated={session.refresh} />;
  }

  const account = { user: state.user, counts: state.counts };
  const expired = state.status === 'expired';

  // Sessão expirada: a tela fica montada, mas fora da vista e do alcance do teclado, para que o
  // texto digitado volte depois do login. Sair por vontade própria continua descartando tudo.
  return (
    <>
      <div className={expired ? 'hidden' : 'contents'}>
        <BrowserRouter key={account.user.id}>
          <AppShell
            user={account.user}
            suspended={expired}
            onSignOut={() => session.signOut(false)}
          >
            <AppRoutes
              account={account}
              onSignOut={session.signOut}
              onAccountRefresh={() => void session.refresh()}
            />
          </AppShell>
        </BrowserRouter>
      </div>
      {expired && (
        <AuthScreen
          onAuthenticated={session.refresh}
          initialNotice="Sua sessão expirou. Entre de novo para continuar; o que você digitou foi mantido."
        />
      )}
    </>
  );
}

export function App() {
  const session = useSession();
  // Fica montado em todos os estados: o navegador pode oferecer a instalação antes do login.
  return (
    <>
      <PwaUpdatePrompt authenticated={session.state.status === 'authenticated'} />
      <SessionScreen session={session} />
    </>
  );
}
