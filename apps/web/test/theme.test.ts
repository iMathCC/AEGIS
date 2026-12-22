import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePreference, resolveTheme, THEME_OPTIONS } from '@/lib/theme';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1]!, m[2]!]),
  );
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => {
    const value = parseInt(hex.slice(i, i + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('preferência de tema', () => {
  it('aceita só valores conhecidos e cai para automático', () => {
    expect(parsePreference('dark')).toBe('dark');
    expect(parsePreference('light')).toBe('light');
    expect(parsePreference('system')).toBe('system');
    expect(parsePreference(null)).toBe('system');
    expect(parsePreference('roxo')).toBe('system');
  });

  it('resolve automático pelo sistema e respeita escolha explícita', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(THEME_OPTIONS.map((o) => o.value)).toEqual(['system', 'light', 'dark']);
  });
});

describe.each([
  ['claro (Mármore)', ':root'],
  ['escuro (Gabinete)', ':root.dark'],
])('contraste WCAG AA do tema %s', (_name, selector) => {
  const t = tokens(selector);
  const pairs: [string, string][] = [
    ['foreground', 'background'],
    ['card-foreground', 'card'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'card'],
    ['muted-foreground', 'muted'],
    ['primary', 'background'],
    ['primary', 'card'],
    ['primary-foreground', 'primary'],
    ['secondary-foreground', 'secondary'],
    ['accent-foreground', 'accent'],
    ['destructive', 'background'],
    ['destructive', 'card'],
    ['destructive-foreground', 'destructive'],
    ['warning', 'background'],
    ['warning', 'card'],
    ['warning-foreground', 'warning'],
    ['success', 'background'],
    ['success', 'card'],
    ['success-foreground', 'success'],
    ['chart-2', 'card'],
  ];
  it.each(pairs)('%s sobre %s ≥ 4,5:1', (fg, bg) => {
    expect(t[fg], `token ${fg}`).toBeDefined();
    expect(t[bg], `token ${bg}`).toBeDefined();
    expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
  });
});

it('os dois temas definem o mesmo conjunto de tokens', () => {
  const light = Object.keys(tokens(':root')).sort();
  const dark = Object.keys(tokens(':root.dark')).sort();
  expect(dark).toEqual(light);
});
