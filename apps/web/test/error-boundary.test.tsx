// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '@/components/ErrorBoundary';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => undefined));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Broken(): never {
  throw new Error('falhou');
}

it('mostra a mensagem sem derrubar o que está em volta e se recupera em outra tela', () => {
  const view = (resetKey: string, broken: boolean) => (
    <>
      <p>menu</p>
      <ErrorBoundary title="Tela indisponível" message="Tente de novo." resetKey={resetKey}>
        {broken ? <Broken /> : <p>conteúdo</p>}
      </ErrorBoundary>
    </>
  );
  const { rerender } = render(view('/a', true));
  expect(screen.getByRole('alert').textContent).toContain('Tela indisponível');
  expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeTruthy();
  expect(screen.getByText('menu')).toBeTruthy();
  rerender(view('/b', false));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('conteúdo')).toBeTruthy();
});
