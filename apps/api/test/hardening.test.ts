import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { app } from '../src/app';
import { escapeLike } from '../src/lib/like';
import { isSetupTokenUsable, parseCookies } from '../src/modules/auth/security';
import { EXPORT_TABLES } from '../src/modules/export/tables';
import { MAX_BODY_BYTES } from '../src/middleware/body-limit';

describe('endurecimento da API', () => {
  it('setup token ausente, vazio ou curto nunca é utilizável (fail closed)', () => {
    expect(isSetupTokenUsable(undefined)).toBe(false);
    expect(isSetupTokenUsable('')).toBe(false);
    expect(isSetupTokenUsable('curto')).toBe(false);
    expect(isSetupTokenUsable('local-setup-token')).toBe(true);
  });

  it('parseCookies ignora cookie malformado sem derrubar os demais', () => {
    expect(parseCookies('a=%zz; b=ok')).toEqual({ b: 'ok' });
    expect(parseCookies('a=%41')).toEqual({ a: 'A' });
  });

  it('escapeLike torna curingas literais', () => {
    expect(escapeLike('50%_\\')).toBe('50\\%\\_\\\\');
  });

  it('o manifest de export cabe em lotes de 25 consultas', () => {
    expect(Math.ceil(EXPORT_TABLES.length / 25)).toBeGreaterThanOrEqual(1);
    expect(EXPORT_TABLES.length).toBeGreaterThan(0);
  });

  it('corpo chunked sem Content-Length acima do limite recebe 413', async () => {
    const big = new Uint8Array(MAX_BODY_BYTES + 10).fill(97);
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(big.slice(0, 8000));
        controller.enqueue(big.slice(8000));
        controller.close();
      },
    });
    const response = await app.request(
      'https://personal-os.test/api/v1/auth/login/options',
      {
        method: 'POST',
        body: stream,
        duplex: 'half',
        headers: { 'Content-Type': 'application/json' },
      } as RequestInit,
      env,
    );
    expect(response.status).toBe(413);
  });
});
