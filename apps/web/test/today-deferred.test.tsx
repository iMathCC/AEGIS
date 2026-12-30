// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LifeToday } from '@/features/today/LifeToday';
import { TodayPage } from '@/features/today/TodayPage';
import { failure, fakeApi } from './support/fake-api';

const down = failure(503, 'INTERNAL');
const FIRST = [
  'GET /execution/dashboard',
  'GET /planning/dashboard',
  'GET /tasks',
  'GET /intelligence/alerts',
  'GET /intelligence/next-actions',
  'GET /intelligence/dashboard',
  'GET /weekly-plan',
  'GET /habits/today',
];
const LATER = [
  'GET /planning/capacity/profile',
  'GET /studies/sessions',
  'GET /observations',
  'GET /life/reading/notes',
  'GET /personal-records',
  'GET /finance-budgets',
];

let api: ReturnType<typeof fakeApi>;
/** Aproxima da tela só a seção que contém o texto; sem texto, a única observada. */
let approach: (text?: string) => void;

beforeEach(() => {
  api = fakeApi(Object.fromEntries([...FIRST, ...LATER].map((route) => [route, down])));
  const watched = new Map<Element, () => void>();
  approach = (text) =>
    act(() =>
      watched.forEach((notify, element) => {
        if (text === undefined || element.textContent?.includes(text)) notify();
      }),
    );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly notify: () => void;
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        this.notify = () => callback([{ isIntersecting: true }]);
      }
      observe(element: Element) {
        watched.set(element, this.notify);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
});

const count = (routes: readonly string[]) => routes.map((route) => api.calls(route).length);

it('Hoje consulta primeiro o que aparece primeiro; o resto, ao se aproximar', async () => {
  render(
    <MemoryRouter>
      <TodayPage timezone="UTC" />
    </MemoryRouter>,
  );
  await waitFor(() => expect(count(FIRST)).toEqual(FIRST.map(() => 1)));
  expect(count(LATER)).toEqual(LATER.map(() => 0));
  // Adiado aparece como carregando, nunca como vazio.
  expect(screen.getByText('Carregando observações…')).toBeTruthy();
  expect(screen.getByText('Carregando sessões…')).toBeTruthy();
  expect(screen.getByText('Carregando pendências…')).toBeTruthy();

  // "Atualizar" não antecipa o que ainda não apareceu.
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));
  await waitFor(() => expect(count(FIRST).slice(0, 6)).toEqual([2, 2, 2, 2, 2, 2]));
  expect(count(LATER)).toEqual(LATER.map(() => 0));

  // Cada seção traz só as próprias consultas, uma vez.
  approach('Capacidade da semana');
  await waitFor(() => expect(count(LATER)).toEqual([1, 0, 0, 0, 0, 0]));
  approach('Sessões de estudo de hoje');
  await waitFor(() => expect(count(LATER)).toEqual([1, 1, 0, 0, 0, 0]));
  approach('Observações registradas hoje');
  await waitFor(() => expect(count(LATER)).toEqual([1, 1, 1, 0, 0, 0]));
  approach('Áreas da vida');
  await waitFor(() =>
    expect(
      count(LATER)
        .slice(3)
        .every((calls) => calls > 0),
    ).toBe(true),
  );
  expect(count(LATER).slice(0, 3)).toEqual([1, 1, 1]);

  // A falha de cada uma aparece.
  await waitFor(() => expect(screen.queryByText(/^Carregando/)).toBeNull());
  const alerts = screen.getAllByRole('alert').map((alert) => alert.textContent);
  const later = alerts.filter((text) => !/Tentar novamente/.test(text ?? '')).length;
  expect(later).toBeGreaterThanOrEqual(2);
  expect(screen.getByText(/Perfil de capacidade indisponível/)).toBeTruthy();
  expect(screen.getByText(/Pendências indisponíveis/)).toBeTruthy();
});

it('áreas da vida: a falha aparece, com nova tentativa', async () => {
  render(
    <MemoryRouter>
      <LifeToday />
    </MemoryRouter>,
  );
  approach();
  expect((await screen.findByRole('alert')).textContent).toContain('Pendências indisponíveis');
  api.on('GET /life/reading/notes', { data: [], meta: { hasMore: false } });
  api.on('GET /personal-records', { data: [] });
  api.on('GET /finance-budgets', { data: { budgets: [] } });
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
});
