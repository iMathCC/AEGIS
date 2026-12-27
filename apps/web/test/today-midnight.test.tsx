// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { QuickCapture } from '@/features/today/QuickCapture';
import { TodayPage } from '@/features/today/TodayPage';
import { fakeApi } from './support/fake-api';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const capture = (today: string) => (
  <MemoryRouter>
    <QuickCapture
      today={today}
      timezone="UTC"
      projects={[]}
      goals={[]}
      onCreated={() => undefined}
    />
  </MemoryRouter>
);
const due = () => screen.getByLabelText<HTMLInputElement>('Prazo local');

it('o prazo proposto acompanha a virada do dia', () => {
  const view = render(capture('2026-12-27'));
  expect(due().value).toBe('2026-12-27');
  view.rerender(capture('2026-12-28'));
  expect(due().value).toBe('2026-12-28');
});

it('prazo escolhido pelo usuário não muda, nem quando é vazio', () => {
  const view = render(capture('2026-12-27'));
  fireEvent.change(due(), { target: { value: '2027-01-10' } });
  view.rerender(capture('2026-12-28'));
  expect(due().value).toBe('2027-01-10');
  fireEvent.change(due(), { target: { value: '' } });
  view.rerender(capture('2026-12-29'));
  expect(due().value).toBe('');
});

const account = {
  user: { displayName: 'Teste', timezone: 'UTC' },
  counts: {},
} as unknown as Parameters<typeof DashboardPage>[0]['account'];

it.each([
  ['Hoje', <TodayPage key="t" timezone="UTC" />],
  ['Visão geral', <DashboardPage key="d" account={account} />],
])('%s: o título e os dados passam ao dia novo', async (_name, page) => {
  vi.useFakeTimers({ now: new Date('2026-12-27T23:58:00.000Z') });
  // Sem rota definida a API falsa responde 404: aqui só importam o título e as datas pedidas.
  const api = fakeApi({});
  render(<MemoryRouter>{page}</MemoryRouter>);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(screen.getByText(/27 de dezembro/)).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
  expect(screen.getByText(/28 de dezembro/)).toBeTruthy();
  const dates = [
    ...api.calls('GET /execution/dashboard').map((call) => call.query.date),
    ...api.calls('GET /studies/dashboard').map((call) => call.query.to),
  ];
  expect(dates.filter((date) => date === '2026-12-28')).toHaveLength(dates.length / 2);
});
