import { useCallback, useEffect, useState } from 'react';
import {
  weeklyReflectionsSchema,
  type ComputedWeeklyReviewDto,
  type WeeklyReflections,
  type WeeklyReviewDto,
} from '@personal-os/shared';
import { ApiError, intelligenceApi, type Page } from '@/lib/api';
import { useNextPage } from '@/lib/use-next-page';
import { localDateIn } from '@/features/studies/time';
import { previousWeekStart, weekStartFor } from './time';

type ReviewSelection =
  | { readonly mode: 'computed'; readonly weekStart: string }
  | { readonly mode: 'saved'; readonly id: string };

export interface ReviewController {
  selection: ReviewSelection;
  currentWeekStart: string;
  previousWeekStartValue: string;
  status: 'loading' | 'ready' | 'error';
  message: string | null;
  computed: ComputedWeeklyReviewDto | null;
  saved: WeeklyReviewDto | null;
  /** Snapshot congelado no salvamento; nunca recalculado. */
  snapshot: ComputedWeeklyReviewDto['snapshot'] | null;
  reflections: WeeklyReflections;
  busy: boolean;
  history: Page<WeeklyReviewDto>;
  historyStatus: 'loading' | 'ready' | 'error';
  historyLoadingMore: boolean;
  historyMoreFailed: boolean;
  /** Só o histórico: recarregar a revisão descartaria reflexões ainda não salvas. */
  reloadHistory: () => void;
  selectWeek: (week: 'current' | 'previous') => void;
  selectSaved: (id: string) => void;
  setReflection: (field: keyof WeeklyReflections, value: string) => void;
  save: () => Promise<void>;
  update: () => Promise<void>;
  loadHistoryMore: () => void;
  reload: () => void;
}

const EMPTY_REFLECTIONS: WeeklyReflections = {
  worked: null,
  didntWork: null,
  learned: null,
  change: null,
  focus: null,
};

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    return 'A revisão foi alterada em outra sessão. Recarregue antes de atualizar.';
  }
  if (error instanceof Error) return error.message;
  return 'Não foi possível concluir a operação.';
}

/** Revisões são computadas sob demanda; somente reflexões e snapshots são gravados. */
export function useReview(timezone: string): ReviewController {
  const currentWeekStart = weekStartFor(localDateIn(timezone, new Date()));
  const [selection, setSelection] = useState<ReviewSelection>({
    mode: 'computed',
    weekStart: currentWeekStart,
  });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [computed, setComputed] = useState<ComputedWeeklyReviewDto | null>(null);
  const [saved, setSaved] = useState<WeeklyReviewDto | null>(null);
  const [reflections, setReflections] = useState<WeeklyReflections>(EMPTY_REFLECTIONS);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<Page<WeeklyReviewDto>>({ items: [], hasMore: false });
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const { loadingMore: historyLoadingMore, cancel, request } = useNextPage();
  const [historyMoreFailed, setHistoryMoreFailed] = useState(false);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const reloadHistory = useCallback(() => setHistoryAttempt((value) => value + 1), []);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setMessage(null);
    setComputed(null);
    setSaved(null);
    setReflections(EMPTY_REFLECTIONS);
    const selected: ReviewSelection = selection;

    void (async () => {
      try {
        if (selected.mode === 'computed') {
          const result = await intelligenceApi.review(selected.weekStart, controller.signal);
          if (controller.signal.aborted) return;
          setComputed(result);
          setSaved(result.saved);
          setReflections(result.saved?.reflections ?? EMPTY_REFLECTIONS);
        } else {
          const result = await intelligenceApi.getSavedReview(selected.id, controller.signal);
          if (controller.signal.aborted) return;
          setSaved(result);
          setReflections(result.reflections);
        }
        if (!controller.signal.aborted) setStatus('ready');
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          setMessage(failureMessage(error));
          setStatus('error');
        }
      }
    })();
    return () => controller.abort();
  }, [selection, attempt]);

  useEffect(() => {
    cancel();
    setHistoryStatus('loading');
    const controller = new AbortController();
    void intelligenceApi
      .listSavedReviews({ limit: 25 }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setHistory(result);
        setHistoryStatus('ready');
      })
      .catch(() => {
        // Histórico indisponível não invalida a revisão da semana, mas é dito na tela.
        if (!controller.signal.aborted) setHistoryStatus('error');
      });
    return () => controller.abort();
  }, [attempt, cancel, historyAttempt]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const selectWeek = useCallback(
    (week: 'current' | 'previous') => {
      setSelection({
        mode: 'computed',
        weekStart: week === 'current' ? currentWeekStart : previousWeekStart(currentWeekStart),
      });
    },
    [currentWeekStart],
  );

  const selectSaved = useCallback((id: string) => {
    setSelection({ mode: 'saved', id });
  }, []);

  const setReflection = useCallback((field: keyof WeeklyReflections, value: string) => {
    setReflections((current) => ({
      ...current,
      [field]: value.trim() === '' ? null : value,
    }));
  }, []);

  const activeSnapshot =
    saved?.snapshot ?? (selection.mode === 'computed' ? computed?.snapshot : null) ?? null;

  const save = useCallback(async () => {
    if (selection.mode !== 'computed' || busy) return;
    setBusy(true);
    try {
      const parsed = weeklyReflectionsSchema.parse(reflections);
      const result = await intelligenceApi.saveReview(
        {
          weekStart: selection.weekStart,
          timezone,
          ...(Object.keys(parsed).length > 0 ? { reflections: parsed } : {}),
        },
        // O cliente HTTP repete a chave quando o conteúdo é o mesmo; texto alterado leva uma nova.
        crypto.randomUUID(),
      );
      setSaved(result);
      setComputed((current) => (current === null ? null : { ...current, saved: result }));
      setReflections(result.reflections);
      reload();
    } catch (error: unknown) {
      setMessage(failureMessage(error));
    } finally {
      setBusy(false);
    }
  }, [busy, reflections, reload, selection, timezone]);

  const update = useCallback(async () => {
    if (saved === null || busy) return;
    setBusy(true);
    try {
      const parsed = weeklyReflectionsSchema.parse(reflections);
      const result = await intelligenceApi.updateReview(
        saved.id,
        { reflections: parsed, version: saved.version },
        crypto.randomUUID(),
        saved.version,
      );
      setSaved(result);
      setReflections(result.reflections);
      reload();
    } catch (error: unknown) {
      setMessage(failureMessage(error));
    } finally {
      setBusy(false);
    }
  }, [busy, reflections, reload, saved]);

  const loadHistoryMore = useCallback(() => {
    const cursor = history.nextCursor;
    if (!history.hasMore || cursor === undefined) return;
    setHistoryMoreFailed(false);
    request(
      (signal) => intelligenceApi.listSavedReviews({ limit: 25, cursor }, signal),
      (next) =>
        setHistory((current) => ({
          items: [...current.items, ...next.items],
          nextCursor: next.nextCursor,
          hasMore: next.hasMore,
        })),
      // A página atual continua na tela; só o aviso muda.
      () => setHistoryMoreFailed(true),
    );
  }, [history.hasMore, history.nextCursor, request]);

  return {
    selection,
    currentWeekStart,
    previousWeekStartValue: previousWeekStart(currentWeekStart),
    status,
    message,
    computed,
    saved,
    snapshot: activeSnapshot,
    reflections,
    busy,
    history,
    historyStatus,
    historyLoadingMore,
    historyMoreFailed,
    reloadHistory,
    selectWeek,
    selectSaved,
    setReflection,
    save,
    update,
    loadHistoryMore,
    reload,
  };
}
