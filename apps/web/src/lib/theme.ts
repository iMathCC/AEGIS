import { useCallback, useSyncExternalStore } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'personal-os:theme';
export const THEME_CHANGE_EVENT = 'personal-os:theme-change';
export const THEME_META_COLORS: Record<ResolvedTheme, string> = {
  light: '#f1f3f0',
  dark: '#14161a',
};

export const THEME_OPTIONS: readonly {
  value: ThemePreference;
  label: string;
  description: string;
}[] = [
  { value: 'system', label: 'Automático', description: 'Segue a configuração do aparelho.' },
  { value: 'light', label: 'Claro — Mármore', description: 'Mármore frio e verde profundo.' },
  { value: 'dark', label: 'Escuro — Gabinete', description: 'Grafite com acentos de bronze.' },
];

export function parsePreference(raw: string | null): ThemePreference {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  return systemDark ? 'dark' : 'light';
}

export function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
}

export function applyTheme(resolved: ResolvedTheme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', THEME_META_COLORS[resolved]);
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
  applyTheme(resolveTheme(preference, systemPrefersDark()));
}

function subscribe(onChange: () => void): () => void {
  const media =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
  const onSystem = () => {
    // Só reage ao sistema quando a preferência é "automático".
    if (readPreference() === 'system') applyTheme(resolveTheme('system', systemPrefersDark()));
    onChange();
  };
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onSystem);
  media?.addEventListener('change', onSystem);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onSystem);
    media?.removeEventListener('change', onSystem);
  };
}

const currentResolved = (): ResolvedTheme =>
  document.documentElement.classList.contains('dark') ? 'dark' : 'light';

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, currentResolved, () => 'light');
}

export function useThemePreference(): [ThemePreference, (value: ThemePreference) => void] {
  const preference = useSyncExternalStore(
    subscribe,
    readPreference,
    (): ThemePreference => 'system',
  );
  const set = useCallback((value: ThemePreference) => setThemePreference(value), []);
  return [preference, set];
}
