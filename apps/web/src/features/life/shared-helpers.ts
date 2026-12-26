import { useCallback, useEffect, useMemo, useState } from 'react';
import { shift } from '@/features/insights/insights';
import { ApiError, type LifePeriod, type Page } from '@/lib/api';
import { deviceTimezone, useCurrentDay } from '@/lib/use-current-day';

export interface AsyncState<T> {
  readonly status: 'loading' | 'ready' | 'error';
  readonly data: T | null;
  readonly error: string | null;
  readonly reload: () => void;
}

export function failureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'CONFLICT' || error.code === 'BUSINESS_RULE_VIOLATION') return error.message;
    if (error.code === 'RATE_LIMITED' || error.status === 429)
      return 'Muitas tentativas em pouco tempo. Aguarde um instante e tente de novo.';
    if (error.status >= 500)
      return 'O servidor não conseguiu concluir agora. Tente de novo em instantes: repetir o mesmo envio não grava em dobro.';
    return `${error.code}: ${error.message}`;
  }
  // `fetch` rejeita com TypeError quando não há rede; a mensagem nativa vem em inglês e não ajuda.
  if (error instanceof TypeError)
    return 'Sem conexão com o servidor. Verifique a internet e tente novamente.';
  if (error instanceof Error) return error.message;
  return 'Não foi possível concluir a operação.';
}

/** 409: o registro mudou em outra aba ou dispositivo depois de carregado aqui. */
export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CONFLICT';
}

export { idempotencyKeyFor, newIdempotencyKey } from '@/lib/idempotency';

/** `nextCursor` é opcional: `undefined` não é um cursor navegável. */
export function hasNextCursor<T>(page: Page<T> | null): page is Page<T> & { nextCursor: string } {
  return page !== null && page.nextCursor !== undefined;
}

export function useLifeResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  deps: readonly unknown[] = [],
): AsyncState<T> {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);
    void loader(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setError(failureMessage(cause));
        setStatus('error');
      });
    return () => controller.abort();
    // O loader é recriado por render; `deps` controla a invalidação explícita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, ...deps]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return { status, data, error, reload };
}

export function useDefaultPeriod(): [LifePeriod, (period: LifePeriod) => void] {
  const today = useCurrentDay(deviceTimezone());
  const [chosen, setChosen] = useState<LifePeriod | null>(null);
  const period = useMemo(() => chosen ?? { from: shift(today, -89), to: today }, [chosen, today]);
  return [period, setChosen];
}

export function formatCents(cents: number, currency = 'BRL'): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(cents / 100);
}

export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatRatio(ratio: number | null): string {
  return ratio === null ? 'desconhecido' : `${Math.round(ratio * 100)}%`;
}
