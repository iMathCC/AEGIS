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
