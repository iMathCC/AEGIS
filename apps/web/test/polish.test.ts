import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('acabamento: movimento reduzido', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

  it('desliga transições e animações quando o sistema pede menos movimento', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(css).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
  });
});

describe('endurecimento do front-end', () => {
  it('safeInternalHref recusa destinos externos e caracteres de controle', async () => {
    const { safeInternalHref } = await import('@/features/today/model');
    expect(safeInternalHref('/tarefas', '/x')).toBe('/tarefas');
    for (const bad of [
      '//evil.com',
      'https://evil.com',
      '/\\evil',
      '/\t/evil.com',
      '/ //evil',
      '/a\nb',
    ]) {
      expect(safeInternalHref(bad, '/x')).toBe('/x');
    }
  });

  it('limpa as reflexões locais e preserva o resto do armazenamento', async () => {
    const store = new Map<string, string>([
      ['personal-os:daily-reflection:2026-12-22', 'texto privado'],
      ['personal-os:theme', 'dark'],
    ]);
    const fake = {
      removeItem: (k: string) => store.delete(k),
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: new Proxy(fake, {
        ownKeys: () => [...store.keys()],
        getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
      }),
      configurable: true,
    });
    const { clearLocalPrivateData } = await import('@/lib/api');
    clearLocalPrivateData();
    expect([...store.keys()]).toEqual(['personal-os:theme']);
  });
});
