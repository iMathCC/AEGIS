// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useResolvedTheme, useThemePreference } from '@/lib/theme';

let systemDark: boolean;
let notifySystem: () => void;

beforeEach(() => {
  systemDark = false;
  localStorage.clear();
  document.documentElement.className = '';
  document.head.innerHTML = '<meta name="theme-color" content="">';
  const listeners = new Set<() => void>();
  notifySystem = () => listeners.forEach((listener) => listener());
  vi.stubGlobal('matchMedia', () => ({
    matches: systemDark,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () =>
  renderHook(() => {
    const [preference, set] = useThemePreference();
    return { preference, set, resolved: useResolvedTheme() };
  }).result;

it('escolher um tema aplica, guarda e pinta a barra do navegador', () => {
  const view = open();
  act(() => view.current.set('dark'));
  expect(view.current).toMatchObject({ preference: 'dark', resolved: 'dark' });
  expect(document.querySelector('meta')?.getAttribute('content')).toBe('#14161a');
  act(() => view.current.set('system'));
  expect(view.current).toMatchObject({ preference: 'system', resolved: 'light' });
  expect(localStorage).toHaveLength(0);
});

it('o sistema só muda o tema quando a preferência é automática', () => {
  const view = open();
  systemDark = true;
  act(notifySystem);
  expect(view.current.resolved).toBe('dark');
  act(() => view.current.set('light'));
  act(notifySystem);
  expect(view.current.resolved).toBe('light');
});

it('sem armazenamento, o tema ainda vale na sessão', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('bloqueado');
  });
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('bloqueado');
  });
  const view = open();
  act(() => view.current.set('dark'));
  expect(view.current).toMatchObject({ preference: 'system', resolved: 'dark' });
});
