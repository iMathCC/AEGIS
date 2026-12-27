// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it } from 'vitest';
import { QuickCapture } from '@/features/today/QuickCapture';

afterEach(cleanup);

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
