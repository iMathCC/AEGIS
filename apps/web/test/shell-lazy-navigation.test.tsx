// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { lazy, Suspense } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/AppShell';

afterEach(cleanup);

/** Abre o AEGIS e pede uma tela cujo arquivo só chega quando `arrive` é chamado. */
function openSlowPage() {
  let arrive: () => void = () => undefined;
  const Slow = lazy(
    () =>
      new Promise<{ default: () => React.ReactNode }>((resolve) => {
        arrive = () => resolve({ default: () => <p>Tela carregada</p> });
      }),
  );
  const user = {
    id: 'u',
    displayName: 'Pessoa',
    timezone: 'UTC',
    locale: 'pt-BR',
    currency: 'BRL',
    setupCompletedAt: null,
  };
  render(
    <MemoryRouter>
      <AppShell user={user} onSignOut={vi.fn()}>
        <Suspense fallback={<p>Carregando</p>}>
          <Routes>
            <Route path="/" element={<p>Hoje</p>} />
            <Route path="*" element={<Slow />} />
          </Routes>
        </Suspense>
      </AppShell>
    </MemoryRouter>,
  );
  const bar = screen.getByRole('navigation', { name: 'Navegação rápida' });
  fireEvent.click(bar.querySelector('a[href="/planejamento/semana"]')!);
  return async () => {
    await act(async () => {
      arrive();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.getByText('Tela carregada')).toBeTruthy();
  };
}

describe('o que a pessoa abre enquanto a tela carrega', () => {
  it('o menu "Mais" continua aberto quando a tela chega', async () => {
    const finish = openSlowPage();
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await finish();
    expect(screen.queryByRole('dialog')).not.toBeNull();
  });

  it('voltar no navegador fecha o menu', () => {
    openSlowPage();
    fireEvent.click(screen.getByRole('button', { name: 'Mais' }));
    fireEvent.popState(window);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
