import { useEffect, useState } from 'react';
import { localDateIn } from '@/features/studies/time';

const CHECK_MS = 60_000;

/**
 * Data local corrente, que acompanha a virada do dia com a tela aberta. Confere a cada minuto e ao
 * voltar para a aba, porque o navegador suspende temporizadores em segundo plano.
 */
export function useCurrentDay(timezone: string): string {
  const [day, setDay] = useState(() => localDateIn(timezone, new Date()));
  useEffect(() => {
    const check = () => setDay(localDateIn(timezone, new Date()));
    check();
    const timer = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [timezone]);
  return day;
}

/** Fuso do aparelho, para as telas que não recebem o da conta. */
export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
