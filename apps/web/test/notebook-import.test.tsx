// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { fakeApi } from './support/fake-api';
import { NotebookImport } from '@/features/notebook/NotebookImport';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function interpret(text: string): void {
  render(<NotebookImport scope="training" onSaved={() => undefined} />);
  fireEvent.change(screen.getByLabelText('Anotações do caderno'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Interpretar' }));
}

it('linha que pode ser data ou repetições começa desmarcada e só entra depois da confirmação', () => {
  interpret('8-10 agachamentos, corrida 20min');
  const box = screen.getByRole<HTMLInputElement>('checkbox');
  expect(box.checked).toBe(false);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Salvar 0/ }).disabled).toBe(true);
  fireEvent.click(box);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Salvar 1/ }).disabled).toBe(false);
});

it('a duração pode ter mais de um algarismo: o campo não some no primeiro', () => {
  interpret('Supino 4x10 60kg');
  fireEvent.change(screen.getByLabelText('Duração (minutos)'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Duração (minutos)'), { target: { value: '50' } });
  expect(screen.getByText(/musculação · 50 min/)).toBeTruthy();
});

it('corrigir a duração não remarca a linha que o usuário desmarcou', () => {
  interpret('Supino 4x10 60kg');
  const duration = screen.getByLabelText('Duração (minutos)');
  const box = screen.getByRole<HTMLInputElement>('checkbox');
  fireEvent.change(duration, { target: { value: '50' } });
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  fireEvent.change(duration, { target: { value: '55' } });
  expect(box.checked).toBe(false);
});

it('a duração não muda enquanto salva: a tela mostra o que foi gravado', async () => {
  let answer = (): void => undefined;
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  fakeApi({ 'POST /life/training/sessions': () => waiting.then(() => ({ data: {} })) });
  interpret('Supino 4x10 60kg');
  const duration = screen.getByLabelText<HTMLInputElement>('Duração (minutos)');
  fireEvent.change(duration, { target: { value: '50' } });
  fireEvent.click(screen.getByRole('button', { name: /^Salvar 1/ }));
  expect(duration.disabled).toBe(true);
  answer();
  expect(await screen.findByText('Salvo.')).toBeTruthy();
});
