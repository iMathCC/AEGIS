// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app/routes';
import { failure, fakeApi } from './support/fake-api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const account = {
  user: { id: 'u', displayName: 'Teste', timezone: 'UTC' },
  counts: { passkeys: 1, activeSessions: 1 },
} as never;

/** Alertas e linha do tempo levam a estes endereços. */
it.each([
  ['/objetivos/r1', 'GET /goals/r1'],
  ['/projetos/r1', 'GET /projects/r1'],
  ['/tarefas/r1', 'GET /tasks/r1'],
  ['/tarefas?taskId=r1', 'GET /tasks/r1'],
])('%s abre o registro', async (path, request) => {
  const empty = { data: [], meta: { hasMore: false } };
  const api = fakeApi({
    'GET /goals': empty,
    'GET /goals/areas': empty,
    'GET /goals/dashboard': failure(503, 'INTERNAL'),
    'GET /projects': empty,
    'GET /tasks': empty,
    [request]: failure(404, 'NOT_FOUND', 'Registro removido.'),
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes account={account} onSignOut={async () => {}} onAccountRefresh={() => {}} />
    </MemoryRouter>,
  );
  expect(screen.queryByText('Página não encontrada')).toBeNull();
  await waitFor(() => expect(api.calls(request)).toHaveLength(1));
  expect(api.unexpected).toEqual([]);
});
