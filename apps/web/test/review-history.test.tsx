// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReviewPage } from '@/features/review/ReviewPage';
import { failure, fakeApi } from './support/fake-api';

const WEEK = 'GET /intelligence/reviews';
const LIST = 'GET /intelligence/reviews/saved';
const EMPTY = 'Nenhuma revisão salva ainda.';
const LOADING = 'Carregando o histórico…';
const FAILED = /Não foi possível carregar o histórico/;
const saved = {
  id: 'r1',
  version: 1,
  status: 'saved',
  weekStart: '2026-12-14',
  weekEnd: '2026-12-20',
  createdAt: '2026-12-20T12:00:00.000Z',
};

let api: ReturnType<typeof fakeApi>;
beforeEach(() => {
  api = fakeApi({ [WEEK]: { data: { snapshot: null, saved: null } } });
});
afterEach(() => {
  cleanup();
  expect(api.unexpected).toEqual([]);
  vi.unstubAllGlobals();
});

const open = () =>
  render(
    <MemoryRouter>
      <ReviewPage timezone="UTC" />
    </MemoryRouter>,
  );

it('carregando não é vazio', async () => {
  let answer = (): void => undefined;
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  api.on(LIST, () => waiting.then(() => ({ data: [], meta: { hasMore: false } })));
  open();
  expect(await screen.findByText(LOADING)).toBeTruthy();
  expect(screen.queryByText(EMPTY)).toBeNull();
  answer();
  expect(await screen.findByText(EMPTY)).toBeTruthy();
  expect(screen.queryByText(LOADING)).toBeNull();
});

it('falha não é vazio, e tentar de novo consulta só o histórico', async () => {
  api.on(LIST, failure(503, 'INTERNAL'));
  open();
  expect((await screen.findByText(FAILED)).getAttribute('role')).toBe('alert');
  expect(screen.queryByText(EMPTY)).toBeNull();
  api.on(LIST, { data: [saved], meta: { hasMore: false } });
  fireEvent.click(screen.getByRole('button', { name: 'Tentar carregar o histórico de novo' }));
  expect(await screen.findByRole('button', { name: /2026-12-14/ })).toBeTruthy();
  expect(screen.queryByText(FAILED)).toBeNull();
  // Recarregar a revisão descartaria reflexões ainda não salvas.
  expect(api.calls(WEEK)).toHaveLength(1);
});
