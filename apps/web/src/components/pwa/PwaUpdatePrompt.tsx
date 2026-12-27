import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { PwaPromptView } from './PwaPromptView';

interface InstallPromptEvent extends Event {
  readonly prompt: () => Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaUpdatePromptProps {
  readonly authenticated: boolean;
}

/** O service worker baixa o app inteiro; espera a primeira tela para não disputar com ela. */
const REGISTER_AFTER_MS = 4_000;

/** Registro explícito: nenhuma atualização de service worker acontece sem confirmação. */
export function PwaUpdatePrompt({ authenticated }: PwaUpdatePromptProps) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);
  const requested = useRef(false);
  const appliedElsewhere = useRef(false);
  const updateRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      updateRef.current = registerSW({
        immediate: true,
        onNeedRefresh: () => {
          setUpdateDismissed(false);
          setUpdateAvailable(true);
        },
        // Outra aba aceitou a versão nova: esta não recarrega sozinha, para não perder texto digitado.
        onNeedReload: () => {
          if (requested.current) {
            window.location.reload();
            return;
          }
          appliedElsewhere.current = true;
          setUpdateDismissed(false);
          setUpdateAvailable(true);
        },
      });
    }, REGISTER_AFTER_MS);
    const onInstallPrompt = (event: Event): void => {
      event.preventDefault();
      setInstallDismissed(false);
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onInstallPrompt);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onInstallPrompt);
    };
  }, []);

  async function applyUpdate(): Promise<void> {
    setUpdateAvailable(false);
    if (appliedElsewhere.current) {
      window.location.reload();
      return;
    }
    requested.current = true;
    await updateRef.current?.(true);
  }

  async function install(): Promise<void> {
    const event = installEvent;
    setInstallEvent(null);
    if (event === null) return;
    await event.prompt();
    await event.userChoice;
  }

  return (
    <PwaPromptView
      authenticated={authenticated}
      updateAvailable={updateAvailable}
      canInstall={installEvent !== null}
      updateDismissed={updateDismissed}
      installDismissed={installDismissed}
      onInstall={() => void install()}
      onUpdate={() => void applyUpdate()}
      onDismissUpdate={() => setUpdateDismissed(true)}
      onDismissInstall={() => setInstallDismissed(true)}
    />
  );
}
