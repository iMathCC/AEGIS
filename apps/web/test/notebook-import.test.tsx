// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { NotebookImport } from '@/features/notebook/NotebookImport';

afterEach(cleanup);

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
