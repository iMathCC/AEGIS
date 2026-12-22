import { useEffect, useState } from 'react';
import { goalsApi, projectsApi, tasksApi } from '@/lib/api';
import type { MapGoal, MapProject, MapTask } from './tree';

export interface MapData {
  readonly goals: readonly MapGoal[];
  readonly projects: readonly MapProject[];
  readonly tasks: readonly MapTask[];
  /** Alguma lista passou do limite carregado: o mapa é parcial e isso é informado. */
  readonly partial: boolean;
}

export interface MapState {
  readonly status: 'loading' | 'ready' | 'error';
  readonly data: MapData | null;
  readonly reload: () => void;
}

/** Reutiliza as listas existentes (até 200 de cada); nenhum endpoint novo. */
export function useMap(): MapState {
  const [status, setStatus] = useState<MapState['status']>('loading');
  const [data, setData] = useState<MapData | null>(null);
  const [attempt, setAttempt] = useState(0);

  /* eslint-disable react-hooks/set-state-in-effect -- carregamento assíncrono */
  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    void Promise.all([
      goalsApi.list({ limit: 200 }, controller.signal),
      projectsApi.list({ limit: 200 }, controller.signal),
      tasksApi.list({ limit: 200 }, controller.signal),
    ])
      .then(([goals, projects, tasks]) => {
        if (controller.signal.aborted) return;
        setData({
          goals: goals.items,
          projects: projects.items,
          tasks: tasks.items,
          partial: [goals, projects, tasks].some((page) => page.hasMore || page.truncated === true),
        });
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, [attempt]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return { status, data, reload: () => setAttempt((value) => value + 1) };
}
