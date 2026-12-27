// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerSW } from 'virtual:pwa-register';
import { PwaUpdatePrompt } from '@/components/pwa/PwaUpdatePrompt';

vi.mock('virtual:pwa-register', () => ({ registerSW: vi.fn() }));

const reload = vi.fn();
const activate = vi.fn(() => Promise.resolve());

/** O que o registro recebeu: avisos de versão à espera e de versão já aplicada. */
function callbacks() {
  const options = vi.mocked(registerSW).mock.calls[0]?.[0] as {
    onNeedRefresh: () => void;
    onNeedReload: () => void;
  };
  return {
    waiting: () => act(() => options.onNeedRefresh()),
    applied: () => act(() => options.onNeedReload()),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(registerSW).mockReturnValue(activate);
  vi.stubGlobal('location', { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('nova versão com a aba aberta', () => {
  const open = () => {
    render(<PwaUpdatePrompt authenticated />);
    act(() => void vi.advanceTimersByTime(4_000));
    return callbacks();
  };
  const update = () => fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }));

  it('só registra depois da primeira tela', () => {
    render(<PwaUpdatePrompt authenticated />);
    act(() => void vi.advanceTimersByTime(3_999));
    expect(registerSW).not.toHaveBeenCalled();
  });

  it('a aba que pediu a atualização recarrega quando ela é aplicada', () => {
    const sw = open();
    sw.waiting();
    update();
    expect(activate).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    sw.applied();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('a outra aba não recarrega sozinha: avisa e espera a decisão', () => {
    const sw = open();
    sw.waiting();
    sw.applied();
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText(/Uma nova versão está pronta/)).toBeTruthy();
    update();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(activate).not.toHaveBeenCalled();
  });
});
