import { useCallback, useEffect, useRef, useState } from 'react';

interface NextPageRequest {
  readonly loadingMore: boolean;
  /** Descarta a página em voo; chame quando a lista for recarregada ou trocada. */
  readonly cancel: () => void;
  readonly request: <T>(
    load: (signal: AbortSignal) => Promise<T>,
    onPage: (page: T) => void,
    onError?: (error: unknown) => void,
  ) => void;
}

/** Uma página extra só vale enquanto a lista que a pediu continua na tela. */
export function useNextPage(): NextPageRequest {
  const inFlight = useRef<AbortController | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const cancel = useCallback(() => {
    inFlight.current?.abort();
    inFlight.current = null;
    setLoadingMore(false);
  }, []);

  useEffect(
    () => () => {
      inFlight.current?.abort();
      inFlight.current = null;
    },
    [],
  );

  const request = useCallback<NextPageRequest['request']>((load, onPage, onError) => {
    if (inFlight.current !== null) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setLoadingMore(true);
    void load(controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) onPage(page);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) onError?.(error);
      })
      .finally(() => {
        if (inFlight.current !== controller) return;
        inFlight.current = null;
        setLoadingMore(false);
      });
  }, []);

  return { loadingMore, cancel, request };
}
