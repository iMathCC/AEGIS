// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DailyReviewPage } from '@/features/today/DailyReviewPage';
import { failure, fakeApi } from './support/fake-api';

const PREFIX = 'personal-os:daily-reflection:';
const down = failure(503, 'INTERNAL');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T23:58:00.000Z') });
  localStorage.clear();
  fakeApi({
    'GET /execution/dashboard': down,
    'GET /intelligence/dashboard': down,
    'GET /planning/dashboard': down,
    'GET /planning/capacity/profile': down,
    'GET /tasks': down,
    'GET /intelligence/alerts': down,
    'GET /intelligence/next-actions': down,
    'GET /observations': down,
    'GET /studies/sessions': down,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const field = () => screen.getByLabelText<HTMLTextAreaElement>(/O que aprendi/);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(): Promise<void> {
  render(
    <MemoryRouter>
      <DailyReviewPage timezone="UTC" />
    </MemoryRouter>,
  );
  await pass(1_000);
}

describe('reflexão do dia aberta na virada da meia-noite', () => {
  it('mantém o texto não salvo e o grava no dia em que foi escrito', async () => {
    await open();
    fireEvent.change(field(), { target: { value: 'Ainda não salvei' } });
    await pass(5 * 60_000);
    expect(field().value).toBe('Ainda não salvei');
    expect(screen.getByText(/Texto de 2026-12-27/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho local' }));
    expect(localStorage.getItem(`${PREFIX}2026-12-27`)).toBe('Ainda não salvei');
    expect(localStorage.getItem(`${PREFIX}2026-12-28`)).toBeNull();
    // Salvo, o campo passa ao dia de hoje.
    expect(field().value).toBe('');
    expect(screen.queryByText(/Texto de 2026-12-27/)).toBeNull();
  });

  it('com o rascunho já salvo, passa ao dia novo e preserva o anterior', async () => {
    await open();
    fireEvent.change(field(), { target: { value: 'Já salvei' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho local' }));
    await pass(5 * 60_000);
    expect(field().value).toBe('');
    expect(localStorage.getItem(`${PREFIX}2026-12-27`)).toBe('Já salvei');
  });

  it('sem texto, passa ao dia novo', async () => {
    await open();
    await pass(5 * 60_000);
    fireEvent.change(field(), { target: { value: 'Dia novo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho local' }));
    expect(localStorage.getItem(`${PREFIX}2026-12-28`)).toBe('Dia novo');
  });

  it('o título passa ao dia novo', async () => {
    await open();
    expect(screen.getByText(/27 de dezembro/)).toBeTruthy();
    await pass(5 * 60_000);
    expect(screen.getByText(/28 de dezembro/)).toBeTruthy();
  });

  it('sem armazenamento local, não afirma que salvou', async () => {
    await open();
    fireEvent.change(field(), { target: { value: 'Texto' } });
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('bloqueado', 'SecurityError');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar rascunho local' }));
    blocked.mockRestore();
    expect(screen.queryByText(/rascunho local salvo/)).toBeNull();
    expect(screen.getByText(/não foi possível salvar/)).toBeTruthy();
    expect(field().value).toBe('Texto');
  });
});
