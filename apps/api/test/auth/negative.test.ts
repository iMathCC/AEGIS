import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualAuthenticator } from '../spike/virtual-authenticator';
import {
  bodyOf,
  loginWith,
  newClient,
  ORIGIN,
  performSetup,
  resetAuthDatabase,
  RP_ID,
} from './helpers';

beforeEach(async () => {
  await resetAuthDatabase();
});

const FAKE_ID = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const fakeCredential = {
  id: FAKE_ID,
  rawId: FAKE_ID,
  type: 'public-key',
  clientExtensionResults: {},
  response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA' },
};

function expectClientError(response: Response): void {
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.status).toBeLessThan(500);
}

describe('autenticação: caminhos de falha fecham (fail closed)', () => {
  it('rotas protegidas respondem 401 sem sessão, nunca 5xx nem dados', async () => {
    const client = await newClient();
    const protectedRoutes: Array<[string, string]> = [
      ['GET', '/auth/me'],
      ['GET', '/auth/sessions'],
      ['GET', '/auth/passkeys'],
      ['GET', '/auth/recovery/status'],
      ['POST', '/auth/logout'],
      ['POST', '/auth/logout-all'],
      ['POST', '/auth/reauth/options'],
      ['POST', '/auth/passkeys/add/options'],
      ['POST', '/auth/recovery/regenerate/prepare'],
      ['PATCH', '/auth/profile'],
      ['DELETE', '/auth/sessions/abcdefgh1234'],
      ['DELETE', '/auth/passkeys/abcdefgh1234'],
    ];
    for (const [method, path] of protectedRoutes) {
      const response = await client.request(path, {
        method,
        ...(method === 'GET' ? {} : { json: {} }),
      });
      expect(response.status, `${method} ${path}`).toBe(401);
      expect(response.headers.get('set-cookie') ?? '').not.toMatch(/__Host-.*session/i);
    }
  });

  it('login com desafio inexistente ou credencial forjada é recusado sem criar sessão', async () => {
    await performSetup();
    const client = await newClient();
    const response = await client.request('/auth/login/verify', {
      method: 'POST',
      json: { challengeId: 'desafio-inexistente-123', credential: fakeCredential },
    });
    expectClientError(response);
    expect(response.status).not.toBe(200);
    expect(response.headers.get('set-cookie') ?? '').not.toContain('session');
    expect((await client.request('/auth/me')).status).toBe(401);
  });

  it('passkey não cadastrada não entra, mesmo com desafio válido', async () => {
    await performSetup();
    const intruder = await VirtualAuthenticator.create({ rpId: RP_ID, origin: ORIGIN });
    const client = await newClient();
    const response = await loginWith(client, intruder);
    expect(response.status).toBe(401);
    expect((await client.request('/auth/me')).status).toBe(401);
  });

  it('desafio de login não pode ser repetido (replay)', async () => {
    const setup = await performSetup();
    const client = await newClient();
    const optionsResponse = await client.request('/auth/login/options', {
      method: 'POST',
      json: {},
    });
    const options = await bodyOf<{
      data: { challengeId: string; options: PublicKeyCredentialRequestOptionsJSON };
    }>(optionsResponse);
    const credential = await setup.authenticator.createAuthenticationResponse(options.data.options);
    const body = { challengeId: options.data.challengeId, credential };
    const first = await client.request('/auth/login/verify', { method: 'POST', json: body });
    expect(first.status).toBe(200);
    const replay = await client.request('/auth/login/verify', { method: 'POST', json: body });
    expect(replay.status).toBeGreaterThanOrEqual(400);
    expect(replay.status).toBeLessThan(500);
  });

  it('desafio de login não serve para reautenticação (propósito diferente)', async () => {
    const setup = await performSetup();
    const other = await newClient();
    const optionsResponse = await other.request('/auth/login/options', {
      method: 'POST',
      json: {},
    });
    const options = await bodyOf<{
      data: { challengeId: string; options: PublicKeyCredentialRequestOptionsJSON };
    }>(optionsResponse);
    const credential = await setup.authenticator.createAuthenticationResponse(options.data.options);
    const response = await setup.client.request('/auth/reauth/verify', {
      method: 'POST',
      json: { challengeId: options.data.challengeId, credential },
    });
    expectClientError(response);
    expect(response.status).not.toBe(200);
  });

  it('recuperação recusa código malformado, código errado e token inventado', async () => {
    await performSetup();
    const client = await newClient();
    const malformed = await client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: 'x' },
    });
    expectClientError(malformed);
    const wrong = await client.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH' },
    });
    expectClientError(wrong);
    expect(wrong.status).not.toBe(200);
    const token = await client.request('/auth/recovery/register/options', {
      method: 'POST',
      json: { recoveryToken: 'token-inventado-que-nao-existe-1234567890' },
    });
    expectClientError(token);
    expect(token.status).not.toBe(200);
  });

  it('sessões e passkeys inexistentes não são encontradas nem afetam as reais', async () => {
    const setup = await performSetup();
    const missing = await setup.client.request('/auth/sessions/sessao-inexistente-1', {
      method: 'DELETE',
    });
    expect(missing.status).toBe(404);
    const badFormat = await setup.client.request('/auth/sessions/a', { method: 'DELETE' });
    expectClientError(badFormat);
    const passkey = await setup.client.request('/auth/passkeys/passkey-inexistente-1', {
      method: 'PATCH',
      json: { name: 'novo nome' },
    });
    expect(passkey.status).toBe(404);
    const removal = await setup.client.request('/auth/passkeys/passkey-inexistente-1', {
      method: 'DELETE',
    });
    expect([401, 403, 404]).toContain(removal.status);
    expect((await setup.client.request('/auth/me')).status).toBe(200);
  });

  it('perfil rejeita fuso inválido e aceita um válido', async () => {
    const setup = await performSetup();
    const bad = await setup.client.request('/auth/profile', {
      method: 'PATCH',
      json: { timezone: 'Marte/Olympus' },
    });
    expectClientError(bad);
    const good = await setup.client.request('/auth/profile', {
      method: 'PATCH',
      json: { timezone: 'America/Manaus' },
    });
    expect(good.status).toBe(200);
    const me = await bodyOf<{ data: { user: { timezone: string } } }>(
      await setup.client.request('/auth/me'),
    );
    expect(me.data.user.timezone).toBe('America/Manaus');
  });
});
