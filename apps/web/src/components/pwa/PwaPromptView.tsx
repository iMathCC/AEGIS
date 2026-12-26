import { Button } from '@/components/ui/button';

export interface PwaPromptViewProps {
  /** Sem sessão, só o aviso de nova versão aparece, e no fluxo da página. */
  readonly authenticated: boolean;
  readonly updateAvailable: boolean;
  readonly canInstall: boolean;
  readonly updateDismissed: boolean;
  readonly installDismissed: boolean;
  readonly onInstall: () => void;
  readonly onUpdate: () => void;
  readonly onDismissUpdate: () => void;
  readonly onDismissInstall: () => void;
}

// Flutua acima da barra inferior (z-20) e ao lado do menu lateral; abaixo de menus e diálogos (z-40+).
const FLOATING_CLASS =
  'pointer-events-none fixed inset-x-0 bottom-20 z-30 flex flex-col items-center gap-2 p-4 lg:bottom-0 lg:left-72';
// No fluxo, ocupa espaço próprio no topo e não tem como cobrir botões das telas de acesso.
const INLINE_CLASS = 'flex flex-col items-center gap-2 bg-background p-4';

export function PwaPromptView({
  authenticated,
  updateAvailable,
  canInstall,
  updateDismissed,
  installDismissed,
  onInstall,
  onUpdate,
  onDismissUpdate,
  onDismissInstall,
}: PwaPromptViewProps) {
  const showUpdate = updateAvailable && !updateDismissed;
  const showInstall = authenticated && canInstall && !installDismissed;
  if (!showUpdate && !showInstall) return null;

  return (
    <div className={authenticated ? FLOATING_CLASS : INLINE_CLASS}>
      {showUpdate && (
        <div
          role="status"
          className="pointer-events-auto flex w-full max-w-lg flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/40 bg-card p-4 text-sm shadow-lg"
        >
          <span>Uma nova versão está pronta. Atualize quando terminar o que está fazendo.</span>
          <div className="flex gap-2">
            <Button type="button" size="sm" className="min-h-11" onClick={onDismissUpdate}>
              Agora não
            </Button>
            <Button type="button" size="sm" className="min-h-11" onClick={onUpdate}>
              Atualizar
            </Button>
          </div>
        </div>
      )}
      {showInstall && (
        <div
          role="status"
          className="pointer-events-auto flex w-full max-w-lg flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-lg"
        >
          <span>Instale o AEGIS para abrir em modo standalone.</span>
          <div className="flex gap-2">
            <Button type="button" size="sm" className="min-h-11" onClick={onDismissInstall}>
              Agora não
            </Button>
            <Button type="button" size="sm" className="min-h-11" onClick={onInstall}>
              Instalar
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
