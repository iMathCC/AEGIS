import { useCallback, useEffect, useState } from 'react';
import type {
  IntelligenceDashboardData,
  IntelligenceTimelineEventDto,
  IntelligenceTimelineQuery,
} from '@personal-os/shared';
import { intelligenceApi, type Page } from '@/lib/api';
import { useNextPage } from '@/lib/use-next-page';

export interface IntelligenceDashboardController {
  data: IntelligenceDashboardData | null;
  loading: boolean;
  message: string | null;
  reload: () => void;
}

/** O painel nunca inventa números: sem resposta, `data` permanece `null`. */
export function useIntelligenceDashboard(weeks: number): IntelligenceDashboardController {
  const [data, setData] = useState<IntelligenceDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setMessage(null);
    void intelligenceApi
      .dashboard({ weeks }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage(error instanceof Error ? error.message : 'Falha ao carregar inteligência.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [weeks, attempt]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return { data, loading, message, reload };
}

export interface IntelligenceTimelineController {
  status: 'loading' | 'ready' | 'error';
  page: Page<IntelligenceTimelineEventDto>;
  loadingMore: boolean;
  message: string | null;
  reload: () => void;
  loadMore: () => void;
}

const TIMELINE_LIMIT = 25;

export function useIntelligenceTimeline(
  area?: IntelligenceTimelineQuery['area'],
): IntelligenceTimelineController {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [page, setPage] = useState<Page<IntelligenceTimelineEventDto>>({
    items: [],
    hasMore: false,
  });
  const { loadingMore, cancel, request } = useNextPage();
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    cancel();
    setStatus('loading');
    setPage({ items: [], hasMore: false });
    setMessage(null);
    void intelligenceApi
      .timeline(
        { limit: TIMELINE_LIMIT, ...(area === undefined ? {} : { area }) },
        controller.signal,
      )
      .then((result) => {
        if (!controller.signal.aborted) {
          setPage(result);
          setStatus('ready');
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage(
            error instanceof Error ? error.message : 'Falha ao carregar a linha do tempo.',
          );
          setStatus('error');
        }
      });
    return () => controller.abort();
  }, [area, attempt, cancel]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const loadMore = useCallback(() => {
    const cursor = page.nextCursor;
    if (!page.hasMore || cursor === undefined) return;
    // Falha ao paginar mantém a página atual; o usuário pode tentar de novo.
    setMessage(null);
    request(
      (signal) =>
        intelligenceApi.timeline(
          { limit: TIMELINE_LIMIT, cursor, ...(area === undefined ? {} : { area }) },
          signal,
        ),
      (next) =>
        setPage((current) => ({
          items: [...current.items, ...next.items],
          nextCursor: next.nextCursor,
          hasMore: next.hasMore,
        })),
      () => setMessage('Não foi possível carregar mais eventos. Tente de novo.'),
    );
  }, [area, page.hasMore, page.nextCursor, request]);

  return { status, page, loadingMore, message, reload, loadMore };
}
