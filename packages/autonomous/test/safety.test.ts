import { describe, expect, it } from 'vitest';
import { checkChangedPaths, checkCommandSafety } from '../src/safety.js';

describe('safety', () => {
  it('bloqueia comandos proibidos', () => {
    expect(checkCommandSafety('git push origin main').ok).toBe(false);
    expect(checkCommandSafety('wrangler deploy').ok).toBe(false);
    expect(checkCommandSafety('wrangler d1 execute DB --remote --command "select 1"').ok).toBe(
      false,
    );
    expect(checkCommandSafety('npm publish').ok).toBe(false);
  });

  it('permite comandos locais seguros', () => {
    expect(checkCommandSafety('npm run test').ok).toBe(true);
    expect(checkCommandSafety('git status --short').ok).toBe(true);
  });

  it('bloqueia caminhos sensíveis', () => {
    expect(checkChangedPaths(['.env.local']).ok).toBe(false);
    expect(checkChangedPaths(['apps/web/src/app.tsx']).ok).toBe(true);
  });
});
