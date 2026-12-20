import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { all, first, run } from '../db/helpers';
import { loginWith, newClient, performSetup, resetAuthDatabase, type Client } from './helpers';
import { pkceS256 } from '../../src/modules/auth/security';
import type { VirtualAuthenticator } from '../spike/virtual-authenticator';

const CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
const CLIENT_SECRET = 'test-google-client-secret';
const REDIRECT_URI = 'https://personal-os.test/api/v1/auth/identity/google/callback';
const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
  GOOGLE_REDIRECT_URI: REDIRECT_URI,
};
const BREVO_ENV = {
  EMAIL_PROVIDER: 'brevo',
  BREVO_API_KEY: 'test-brevo-api-key',
  EMAIL_FROM: 'no-reply@example.com',
  EMAIL_FROM_NAME: 'Personal OS Test',
};

const KEY_ID = 'test-key-1';

interface TestKeys {
  privateKey: CryptoKey;
  publicJwk: Record<string, unknown>;
}

let keys: TestKeys;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function generateKeys(): Promise<TestKeys> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in pair)) throw new Error('Par RSA esperado.');
  const pairKeys = pair;
  const exported = await crypto.subtle.exportKey('jwk', pairKeys.publicKey);
  if (!('n' in exported) || !('e' in exported)) {
    throw new Error('JWK RSA esperado.');
  }
  return {
    privateKey: pairKeys.privateKey,
    publicJwk: { kty: 'RSA', n: exported.n, e: exported.e, kid: KEY_ID, alg: 'RS256', use: 'sig' },
  };
}

async function signJwt(payload: Record<string, unknown>): Promise<string> {
  const encoder = new TextEncoder();
  const header = toBase64Url(
    encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KEY_ID })),
  );
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keys.privateKey,
    encoder.encode(`${header}.${body}`),
  );
  return `${header}.${body}.${toBase64Url(new Uint8Array(signature))}`;
}

interface FetchControl {
  nonce: string | null;
  challenge: string | null;
  authorizationCode: string;
  payloadOverrides: Record<string, unknown>;
  corruptSignature: boolean;
  tokenError: boolean;
  brevoEnabled: boolean;
  brevoFail: boolean;
  emails: Array<{ to: string; subject: string; text: string; html: string }>;
  tokenRequests: number;
}

function newControl(): FetchControl {
  return {
    nonce: null,
    challenge: null,
    authorizationCode: 'auth-code-1',
    payloadOverrides: {},
    corruptSignature: false,
    tokenError: false,
    brevoEnabled: true,
    brevoFail: false,
    emails: [],
    tokenRequests: 0,
  };
}

function installFetchMock(control: FetchControl): void {
  const mock = vi.fn(
    async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
        return new Response(JSON.stringify({ keys: [keys.publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        control.tokenRequests += 1;
        if (control.tokenError) return new Response('{}', { status: 400 });
        const body = new URLSearchParams(String(init?.body ?? ''));
        if (
          body.get('client_id') !== CLIENT_ID ||
          body.get('client_secret') !== CLIENT_SECRET ||
          body.get('redirect_uri') !== REDIRECT_URI ||
          body.get('grant_type') !== 'authorization_code' ||
          body.get('code') !== control.authorizationCode
        ) {
          return new Response('{}', { status: 400 });
        }
        const verifier = body.get('code_verifier') ?? '';
        if (verifier.length === 0) return new Response('{}', { status: 400 });
        if (control.challenge === null || (await pkceS256(verifier)) !== control.challenge) {
          return new Response('{}', { status: 400 });
        }
        const nowSeconds = Math.floor(Date.now() / 1000);
        const payload: Record<string, unknown> = {
          iss: 'https://accounts.google.com',
          aud: CLIENT_ID,
          sub: 'google-subject-1',
          email: 'owner@example.com',
          email_verified: true,
          name: 'Proprietário',
          iat: nowSeconds,
          exp: nowSeconds + 3600,
          nonce: control.nonce,
          ...control.payloadOverrides,
        };
        let token = await signJwt(payload);
        if (control.corruptSignature) {
          token = `${token.slice(0, -2)}AA`;
        }
        return new Response(JSON.stringify({ id_token: token, access_token: 'opaque' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === 'https://api.brevo.com/v3/smtp/email') {
        if (!control.brevoEnabled) throw new Error('Brevo não deveria ser chamado');
        if (control.brevoFail) return new Response('{}', { status: 500 });
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          to?: Array<{ email?: string }>;
          subject?: string;
          textContent?: string;
          htmlContent?: string;
        };
        control.emails.push({
          to: parsed.to?.[0]?.email ?? '',
          subject: parsed.subject ?? '',
          text: parsed.textContent ?? '',
          html: parsed.htmlContent ?? '',
        });
        return new Response(JSON.stringify({ messageId: 'test-message' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Fetch inesperado no teste: ${url}`);
    },
  );
  vi.stubGlobal('fetch', mock);
}

interface StartResult {
  authorizationUrl: URL;
  state: string;
  nonce: string;
}

async function startGoogle(
  client: Client,
  control: FetchControl,
  options: { mode?: 'login' | 'link'; deviceType?: 'desktop' | 'mobile' } = {},
): Promise<StartResult> {
  const response = await client.request('/auth/identity/google/start', {
    method: 'POST',
    json: { mode: options.mode ?? 'login', deviceType: options.deviceType ?? 'desktop' },
  });
  if (response.status !== 200) {
    throw new Error(`start falhou: ${response.status} ${await response.text()}`);
  }
  const body = (await response.json()) as { data: { authorizationUrl: string; expiresAt: string } };
  const authorizationUrl = new URL(body.data.authorizationUrl);
  const state = authorizationUrl.searchParams.get('state') ?? '';
  const nonce = authorizationUrl.searchParams.get('nonce') ?? '';
  control.nonce = nonce;
  control.challenge = authorizationUrl.searchParams.get('code_challenge');
  return { authorizationUrl, state, nonce };
}

async function googleCallback(
  client: Client,
  state: string,
  code = 'auth-code-1',
): Promise<Response> {
  return client.request(
    `/auth/identity/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
  );
}

async function completeGoogle(client: Client): Promise<Response> {
  return client.request('/auth/identity/google/complete', { method: 'POST', json: {} });
}

async function linkGoogleOwner(setupClient: Client, control: FetchControl): Promise<void> {
  const start = await startGoogle(setupClient, control, { mode: 'link', deviceType: 'desktop' });
  const callback = await googleCallback(setupClient, start.state);
  expect(callback.status).toBe(302);
  expect(callback.headers.get('location')).toBe('/configuracoes?google=linked');
}

function extractCode(text: string): string {
  const match = text.match(/(\d{6})/);
  if (match === null) throw new Error('Código ausente no e-mail de teste.');
  return match[1]!;
}

async function createMobileTrustedSession(authenticator: VirtualAuthenticator): Promise<Client> {
  const mobile = await newClient(
    '198.51.100.20',
    'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile',
  );
  const login = await loginWith(mobile, authenticator);
  expect(login.status).toBe(200);
  const register = await mobile.request('/auth/devices', {
    method: 'POST',
    json: { name: 'Celular principal', confirm: true },
  });
  expect(register.status).toBe(201);
  return mobile;
}

function responseJson<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}

beforeAll(async () => {
  keys = await generateKeys();
});

beforeEach(async () => {
  vi.unstubAllGlobals();
  await resetAuthDatabase();
});

describe('OIDC Google — autorização, PKCE e validação do token', () => {
  it('monta URL de autorização correta e bloqueia Google não configurado', async () => {
    const client = await newClient();
    const unavailable = await client.request('/auth/identity/google/start', {
      method: 'POST',
      json: { mode: 'login', deviceType: 'desktop' },
    });
    expect(unavailable.status).toBe(503);

    const control = newControl();
    installFetchMock(control);
    client.env = { ...GOOGLE_ENV };
    const start = await startGoogle(client, control);
    expect(start.authorizationUrl.origin).toBe('https://accounts.google.com');
    expect(start.authorizationUrl.pathname).toBe('/o/oauth2/v2/auth');
    expect(start.authorizationUrl.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(start.authorizationUrl.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(start.authorizationUrl.searchParams.get('response_type')).toBe('code');
    expect(start.authorizationUrl.searchParams.get('scope')).toContain('openid');
    expect(start.authorizationUrl.searchParams.get('scope')).toContain('email');
    expect(start.authorizationUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(start.authorizationUrl.searchParams.get('code_challenge')).toMatch(
      /^[A-Za-z0-9_-]{43}$/,
    );
    expect(start.authorizationUrl.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(start.authorizationUrl.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it('rejeita state inválido, expirado e replay sem emitir ticket', async () => {
    const client = await newClient();
    client.env = { ...GOOGLE_ENV };
    const control = newControl();
    installFetchMock(control);

    const start = await startGoogle(client, control);
    const invalid = await googleCallback(client, 'state-invalido');
    expect(invalid.status).toBe(302);
    expect(invalid.headers.get('location')).toBe('/?auth_error=google_expired');

    await run(
      "UPDATE oauth_transactions SET created_at = '2000-01-01T00:00:00.000Z', expires_at = '2000-01-02T00:00:00.000Z'",
    );
    const expired = await googleCallback(client, start.state);
    expect(expired.headers.get('location')).toBe('/?auth_error=google_expired');

    const fresh = await startGoogle(client, control);
    const first = await googleCallback(client, fresh.state);
    // Sem conta existente, o login falha fechado e não emite ticket nem sessão.
    expect(first.headers.get('location')).toBe('/?auth_error=activation_required');
    const replay = await googleCallback(client, fresh.state);
    expect(replay.headers.get('location')).toBe('/?auth_error=google_expired');
    expect(await all('SELECT id FROM login_tickets')).toEqual([]);
    expect(client.cookies['__Host-pos_google_ticket']).toBeUndefined();
  });

  const tokenFailures: Array<[string, (control: FetchControl) => void]> = [
    ['issuer incorreto', (c) => (c.payloadOverrides = { iss: 'https://evil.example' })],
    ['audience incorreta', (c) => (c.payloadOverrides = { aud: 'outro-client-id' })],
    ['e-mail não verificado', (c) => (c.payloadOverrides = { email_verified: false })],
    ['token expirado', (c) => (c.payloadOverrides = { iat: 1000, exp: 2000 })],
    ['iat no futuro', (c) => (c.payloadOverrides = { iat: 9999999999, exp: 9999999999 })],
    ['nonce divergente', (c) => (c.payloadOverrides = { nonce: 'nonce-de-outro-fluxo' })],
    ['sem subject', (c) => (c.payloadOverrides = { sub: '' })],
    ['assinatura corrompida', (c) => (c.corruptSignature = true)],
    ['falha na troca do code', (c) => (c.tokenError = true)],
  ];

  for (const [label, mutate] of tokenFailures) {
    it(`rejeita ${label}`, async () => {
      const client = await newClient();
      client.env = { ...GOOGLE_ENV };
      const control = newControl();
      installFetchMock(control);
      const start = await startGoogle(client, control);
      mutate(control);
      const callback = await googleCallback(client, start.state);
      expect(callback.status).toBe(302);
      expect(callback.headers.get('location')).toBe('/?auth_error=google_failed');
      // Não emite ticket novo; o cookie eventualmente presente é apenas limpeza (Max-Age=0).
      expect(callback.headers.getSetCookie()).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^__Host-pos_google_ticket=[^;]+;/)]),
      );
      expect(await all('SELECT id FROM login_tickets')).toEqual([]);
    });
  }

  it('rejeita PKCE divergente: o verifier enviado deve corresponder ao challenge', async () => {
    const client = await newClient();
    client.env = { ...GOOGLE_ENV };
    const control = newControl();
    installFetchMock(control);
    const start = await startGoogle(client, control);
    control.challenge = 'challenge-de-outro-fluxo';
    const callback = await googleCallback(client, start.state);
    expect(callback.headers.get('location')).toBe('/?auth_error=google_failed');
    expect(control.tokenRequests).toBe(1);
  });

  it('bloqueia vínculo Google sem sessão autenticada ou com sessão divergente', async () => {
    const control = newControl();
    installFetchMock(control);
    const anonymous = await newClient();
    anonymous.env = { ...GOOGLE_ENV };
    const unauthorized = await anonymous.request('/auth/identity/google/start', {
      method: 'POST',
      json: { mode: 'link', deviceType: 'desktop' },
    });
    expect(unauthorized.status).toBe(401);

    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    const start = await startGoogle(setup.client, control, {
      mode: 'link',
      deviceType: 'desktop',
    });
    const other = await newClient('198.51.100.99');
    other.env = { ...GOOGLE_ENV };
    const callback = await googleCallback(other, start.state);
    expect(callback.headers.get('location')).toBe('/?auth_error=google_session_mismatch');
    expect(await all('SELECT id FROM auth_identities')).toEqual([]);
  });

  it('exige CSRF no complete e em mutações de aprovação', async () => {
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    const complete = await setup.client.request('/auth/identity/google/complete', {
      method: 'POST',
      json: {},
      skipCsrf: true,
    });
    expect(complete.status).toBe(403);
    const approve = await setup.client.request('/auth/approvals/qualquer-id/approve', {
      method: 'POST',
      json: { userCode: '123456' },
      skipCsrf: true,
    });
    expect(approve.status).toBe(403);
  });
});

describe('vínculo Google e login no computador com aprovação móvel', () => {
  it('vincula Google à conta existente preservando user ID, passkeys, recovery codes, timezone e dados', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    const before = await Promise.all([
      first<{ id: string; display_name: string; timezone: string; setup_completed_at: string }>(
        'SELECT id, display_name, timezone, setup_completed_at FROM users',
      ),
      all<{ id: string; public_key: string; counter: number }>(
        'SELECT id, public_key, counter FROM passkeys ORDER BY id',
      ),
      all<{ id: string; code_hash: string; used_at: string | null }>(
        'SELECT id, code_hash, used_at FROM recovery_codes ORDER BY id',
      ),
      first<{ count: number }>('SELECT COUNT(*) AS count FROM audit_log'),
    ]);
    setup.client.env = { ...GOOGLE_ENV };

    await linkGoogleOwner(setup.client, control);

    const after = await Promise.all([
      first<{ id: string; display_name: string; timezone: string; setup_completed_at: string }>(
        'SELECT id, display_name, timezone, setup_completed_at FROM users',
      ),
      all<{ id: string; public_key: string; counter: number }>(
        'SELECT id, public_key, counter FROM passkeys ORDER BY id',
      ),
      all<{ id: string; code_hash: string; used_at: string | null }>(
        'SELECT id, code_hash, used_at FROM recovery_codes ORDER BY id',
      ),
      first<{ count: number }>('SELECT COUNT(*) AS count FROM audit_log'),
      first<{ count: number }>('SELECT COUNT(*) AS count FROM users'),
      first<{ subject: string; email: string; email_verified: number; user_id: string }>(
        'SELECT subject, email, email_verified, user_id FROM auth_identities',
      ),
      setup.client.request('/auth/identity/google'),
    ]);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]).toEqual(before[1]);
    expect(after[2]).toEqual(before[2]);
    expect(after[3]!.count).toBeGreaterThan(before[3]!.count);
    expect(after[4]!.count).toBe(1);
    expect(after[5]).toEqual({
      subject: 'google-subject-1',
      email: 'owner@example.com',
      email_verified: 1,
      user_id: before[0].id,
    });
    const identityResponse = after[6] as Response;
    expect(identityResponse.status).toBe(200);
    const identityBody = await responseJson<{
      data: { google: { email: string; linkedAt: string; lastLoginAt: string | null } | null };
    }>(identityResponse);
    expect(identityBody.data.google?.email).toBe('owner@example.com');
    expect(identityBody.data.google?.lastLoginAt).toBeNull();

    const secondLink = await setup.client.request('/auth/identity/google/start', {
      method: 'POST',
      json: { mode: 'link', deviceType: 'desktop' },
    });
    expect(secondLink.status).toBe(409);
  });

  it('login desktop exige aprovação explícita em celular confiável e cria sessão só após aprovar', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);
    const mobile = await createMobileTrustedSession(setup.authenticator);

    const desktop = await newClient(
      '203.0.113.50',
      'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0',
    );
    desktop.env = { ...GOOGLE_ENV };
    const start = await startGoogle(desktop, control, { deviceType: 'desktop' });
    const callback = await googleCallback(desktop, start.state);
    expect(callback.headers.get('location')).toBe('/?auth=google_ready');
    expect(callback.headers.getSetCookie()).toEqual(
      expect.arrayContaining([expect.stringContaining('__Host-pos_google_ticket=')]),
    );
    const complete = await completeGoogle(desktop);
    expect(complete.status).toBe(200);
    const completeBody = await responseJson<{
      data: {
        status: string;
        approval?: {
          requestId: string;
          pollToken: string;
          userCode: string;
          expiresAt: string;
          approvalUrl: string;
        };
      };
    }>(complete);
    expect(completeBody.data.status).toBe('approval_required');
    const approval = completeBody.data.approval!;
    expect(approval.userCode).toMatch(/^\d{6}$/);
    expect(approval.approvalUrl).toContain(`/approval/${approval.requestId}`);
    expect(desktop.cookies['__Host-pos_session']).toBeUndefined();

    const stored = await first<{ secret_hash: string; user_code: string; status: string }>(
      'SELECT secret_hash, user_code, status FROM mobile_auth_requests WHERE id = ?',
      approval.requestId,
    );
    expect(stored.status).toBe('pending');
    expect(stored.secret_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.secret_hash).not.toBe(approval.pollToken);

    const pending = await desktop.request('/auth/approvals/poll', {
      method: 'POST',
      json: { requestId: approval.requestId, pollToken: approval.pollToken },
    });
    expect(pending.status).toBe(200);
    expect((await responseJson<{ data: { status: string } }>(pending)).data.status).toBe('pending');
    expect(desktop.cookies['__Host-pos_session']).toBeUndefined();

    const mobilePending = await mobile.request('/auth/approvals');
    expect(mobilePending.status).toBe(200);
    const mobilePendingBody = await responseJson<{
      data: Array<{ id: string; userCode: string; requestingDevice: string }>;
    }>(mobilePending);
    expect(mobilePendingBody.data).toHaveLength(1);
    expect(mobilePendingBody.data[0]).toMatchObject({
      id: approval.requestId,
      userCode: approval.userCode,
    });

    const detail = await mobile.request(`/auth/approvals/${approval.requestId}`);
    expect(detail.status).toBe(200);
    expect((await responseJson<{ data: { id: string; status: string } }>(detail)).data.status).toBe(
      'pending',
    );

    const wrongCode = await mobile.request(`/auth/approvals/${approval.requestId}/approve`, {
      method: 'POST',
      json: { userCode: '000000' === approval.userCode ? '111111' : '000000' },
    });
    expect(wrongCode.status).toBe(403);

    // Sessão autenticada em dispositivo não confiável não pode aprovar.
    const untrusted = await newClient('198.51.100.77', 'Mozilla/5.0 (Windows NT 10.0) Edge/140');
    const untrustedLogin = await loginWith(untrusted, setup.authenticator);
    expect(untrustedLogin.status).toBe(200);
    const untrustedList = await untrusted.request('/auth/approvals');
    expect(untrustedList.status).toBe(403);
    const untrustedApprove = await untrusted.request(
      `/auth/approvals/${approval.requestId}/approve`,
      { method: 'POST', json: { userCode: approval.userCode } },
    );
    expect(untrustedApprove.status).toBe(403);

    const approve = await mobile.request(`/auth/approvals/${approval.requestId}/approve`, {
      method: 'POST',
      json: { userCode: approval.userCode },
    });
    expect(approve.status).toBe(200);

    const sessionsBefore = await first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
      setup.userId,
    );
    const firstPoll = await desktop.request('/auth/approvals/poll', {
      method: 'POST',
      json: { requestId: approval.requestId, pollToken: approval.pollToken },
    });
    expect(firstPoll.status).toBe(200);
    const firstPollBody = await responseJson<{
      data: { status: string; user?: { id: string }; session?: { id: string } };
    }>(firstPoll);
    expect(firstPollBody.data.status).toBe('approved');
    expect(firstPollBody.data.user?.id).toBe(setup.userId);
    expect(desktop.cookies['__Host-pos_session']).toBeDefined();
    await desktop.refreshCsrf();
    const me = await desktop.request('/auth/me');
    expect(me.status).toBe(200);
    expect(
      (await responseJson<{ data: { user: { id: string; timezone: string } } }>(me)).data.user,
    ).toMatchObject({
      id: setup.userId,
      timezone: 'America/Sao_Paulo',
    });

    const sessionsAfter = await first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
      setup.userId,
    );
    expect(sessionsAfter.count).toBe(sessionsBefore.count + 1);

    // Replay do mesmo poll não emite segunda sessão.
    const sessionCookieBeforeReplay = desktop.cookies['__Host-pos_session'];
    const replay = await desktop.request('/auth/approvals/poll', {
      method: 'POST',
      json: { requestId: approval.requestId, pollToken: approval.pollToken },
    });
    expect(replay.status).toBe(200);
    const replayBody = await responseJson<{ data: { status: string } }>(replay);
    expect(replayBody.data.status).toBe('consumed');
    expect(desktop.cookies['__Host-pos_session']).toBe(sessionCookieBeforeReplay);
    const sessionsAfterReplay = await first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND revoked_at IS NULL',
      setup.userId,
    );
    expect(sessionsAfterReplay.count).toBe(sessionsAfter.count);

    // Segunda aprovação da mesma solicitação não tem efeito.
    const secondApprove = await mobile.request(`/auth/approvals/${approval.requestId}/approve`, {
      method: 'POST',
      json: { userCode: approval.userCode },
    });
    expect([409, 429]).toContain(secondApprove.status);

    const identities = await first<{ last_login_at: string | null }>(
      'SELECT last_login_at FROM auth_identities',
    );
    expect(identities.last_login_at).not.toBeNull();
    const audit = await all<{ entity_type: string; action: string; after_json: string | null }>(
      'SELECT entity_type, action, after_json FROM audit_log',
    );
    expect(
      audit.some(
        (row) =>
          row.action === 'update' &&
          row.entity_type === 'mobile_auth_request' &&
          row.after_json?.includes('approved'),
      ),
    ).toBe(true);
    expect(
      audit.some(
        (row) =>
          row.action === 'login' && row.after_json?.includes('google_mobile_approval') === true,
      ),
    ).toBe(true);
    for (const row of audit) {
      expect(row.after_json ?? '').not.toContain(approval.pollToken);
      expect(row.after_json ?? '').not.toContain(approval.userCode);
    }
  });

  it('rejeição, expiração e device solicitante bloqueado não criam sessão', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);
    const mobile = await createMobileTrustedSession(setup.authenticator);

    const createApproval = async (ip: string) => {
      const desktop = await newClient(ip, 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0');
      desktop.env = { ...GOOGLE_ENV };
      const start = await startGoogle(desktop, control, { deviceType: 'desktop' });
      await googleCallback(desktop, start.state);
      const complete = await completeGoogle(desktop);
      const body = await responseJson<{
        data: {
          status: string;
          approval?: { requestId: string; pollToken: string; userCode: string };
        };
      }>(complete);
      expect(body.data.status).toBe('approval_required');
      return { desktop, approval: body.data.approval! };
    };

    // Rejeição explícita.
    const firstAttempt = await createApproval('203.0.113.61');
    const reject = await mobile.request(
      `/auth/approvals/${firstAttempt.approval.requestId}/reject`,
      {
        method: 'POST',
        json: {},
      },
    );
    expect(reject.status).toBe(200);
    const rejectedPoll = await firstAttempt.desktop.request('/auth/approvals/poll', {
      method: 'POST',
      json: {
        requestId: firstAttempt.approval.requestId,
        pollToken: firstAttempt.approval.pollToken,
      },
    });
    expect((await responseJson<{ data: { status: string } }>(rejectedPoll)).data.status).toBe(
      'rejected',
    );
    expect(firstAttempt.desktop.cookies['__Host-pos_session']).toBeUndefined();

    // Expiração antes do poll.
    const secondAttempt = await createApproval('203.0.113.62');
    await run(
      "UPDATE mobile_auth_requests SET created_at = '2000-01-01T00:00:00.000Z', expires_at = '2000-01-02T00:00:00.000Z' WHERE id = ?",
      secondAttempt.approval.requestId,
    );
    const approveExpired = await mobile.request(
      `/auth/approvals/${secondAttempt.approval.requestId}/approve`,
      { method: 'POST', json: { userCode: secondAttempt.approval.userCode } },
    );
    expect([409, 429]).toContain(approveExpired.status);
    const expiredPoll = await secondAttempt.desktop.request('/auth/approvals/poll', {
      method: 'POST',
      json: {
        requestId: secondAttempt.approval.requestId,
        pollToken: secondAttempt.approval.pollToken,
      },
    });
    expect((await responseJson<{ data: { status: string } }>(expiredPoll)).data.status).toBe(
      'expired',
    );
    expect(secondAttempt.desktop.cookies['__Host-pos_session']).toBeUndefined();
  });

  it('bloqueia aprovação pelo próprio dispositivo solicitante e limita polling abusivo', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);
    await createMobileTrustedSession(setup.authenticator);

    // Torna o próprio cliente de setup (desktop) confiável também.
    const register = await setup.client.request('/auth/devices', {
      method: 'POST',
      json: { name: 'Desktop confiável', confirm: true },
    });
    expect(register.status).toBe(201);

    const start = await startGoogle(setup.client, control, { deviceType: 'desktop' });
    await googleCallback(setup.client, start.state);
    const complete = await completeGoogle(setup.client);
    const body = await responseJson<{
      data: {
        status: string;
        approval?: { requestId: string; pollToken: string; userCode: string };
      };
    }>(complete);
    expect(body.data.status).toBe('approval_required');
    const approval = body.data.approval!;

    const selfApprove = await setup.client.request(
      `/auth/approvals/${approval.requestId}/approve`,
      { method: 'POST', json: { userCode: approval.userCode } },
    );
    expect(selfApprove.status).toBe(403);

    const poller = await newClient('203.0.113.80');
    poller.env = { ...GOOGLE_ENV };
    let lastStatus = 0;
    for (let index = 0; index < 61; index += 1) {
      const response = await poller.request('/auth/approvals/poll', {
        method: 'POST',
        json: { requestId: approval.requestId, pollToken: approval.pollToken },
      });
      lastStatus = response.status;
      if (response.status === 429) break;
      expect(response.status).toBe(200);
    }
    expect(lastStatus).toBe(429);
  });

  it('polls concorrentes após aprovação emitem apenas uma sessão', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);
    const mobile = await createMobileTrustedSession(setup.authenticator);

    const desktop = await newClient('203.0.113.90');
    desktop.env = { ...GOOGLE_ENV };
    const start = await startGoogle(desktop, control, { deviceType: 'desktop' });
    await googleCallback(desktop, start.state);
    const complete = await completeGoogle(desktop);
    const approval = (
      await responseJson<{
        data: {
          status: string;
          approval: { requestId: string; pollToken: string; userCode: string };
        };
      }>(complete)
    ).data.approval;

    const approve = await mobile.request(`/auth/approvals/${approval.requestId}/approve`, {
      method: 'POST',
      json: { userCode: approval.userCode },
    });
    expect(approve.status).toBe(200);

    const before = await first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?',
      setup.userId,
    );
    const [firstPoll, secondPoll] = await Promise.all([
      desktop.request('/auth/approvals/poll', {
        method: 'POST',
        json: { requestId: approval.requestId, pollToken: approval.pollToken },
      }),
      desktop.request('/auth/approvals/poll', {
        method: 'POST',
        json: { requestId: approval.requestId, pollToken: approval.pollToken },
      }),
    ]);
    expect([200, 409]).toContain(firstPoll.status);
    expect([200, 409]).toContain(secondPoll.status);
    const statuses = await Promise.all(
      [firstPoll, secondPoll]
        .filter((response) => response.status === 200)
        .map(
          async (response) =>
            (await responseJson<{ data: { status: string } }>(response)).data.status,
        ),
    );
    expect(statuses.filter((status) => status === 'approved')).toHaveLength(1);
    const after = await first<{ count: number }>(
      'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ?',
      setup.userId,
    );
    expect(after.count).toBe(before.count + 1);
  });
});

describe('login no celular com código temporário por e-mail', () => {
  it('envia código real pelo adaptador, valida hash/uso único/auditoria e registra dispositivo só com confirmação', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);

    const mobile = await newClient(
      '198.51.100.40',
      'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile',
      {
        ...GOOGLE_ENV,
        ...BREVO_ENV,
      },
    );
    const start = await startGoogle(mobile, control, { deviceType: 'mobile' });
    const callback = await googleCallback(mobile, start.state);
    expect(callback.headers.get('location')).toBe('/?auth=google_ready');
    const complete = await completeGoogle(mobile);
    expect(complete.status).toBe(200);
    const completeText = await complete.clone().text();
    const completeBody = JSON.parse(completeText) as {
      data: {
        status: string;
        email?: { challengeId: string; email: string; expiresAt: string; delivery: string };
      };
    };
    expect(completeBody.data.status).toBe('email_required');
    const emailChallenge = completeBody.data.email!;
    expect(emailChallenge).toMatchObject({
      email: 'owner@example.com',
      delivery: 'sent',
    });
    expect(completeText).not.toContain('123456');

    expect(control.emails).toHaveLength(1);
    expect(control.emails[0]!.to).toBe('owner@example.com');
    expect(control.emails[0]!.subject).toContain('Personal OS');
    const code = extractCode(control.emails[0]!.text);
    expect(code).toMatch(/^\d{6}$/);
    expect(completeText).not.toContain(code);
    expect(control.emails[0]!.html).toContain(code);

    const stored = await first<{ code_hash: string; attempts: number; consumed_at: string | null }>(
      'SELECT code_hash, attempts, consumed_at FROM email_login_challenges WHERE id = ?',
      emailChallenge.challengeId,
    );
    expect(stored.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored.code_hash).not.toBe(code);
    expect(stored.attempts).toBe(0);
    expect(stored.consumed_at).toBeNull();

    const wrong = code === '000000' ? '111111' : '000000';
    const wrongVerify = await mobile.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId: emailChallenge.challengeId, code: wrong, trustDevice: false },
    });
    expect(wrongVerify.status).toBe(401);
    expect(mobile.cookies['__Host-pos_session']).toBeUndefined();
    expect(
      (
        await first<{ attempts: number }>(
          'SELECT attempts FROM email_login_challenges WHERE id = ?',
          emailChallenge.challengeId,
        )
      ).attempts,
    ).toBe(1);

    const verify = await mobile.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId: emailChallenge.challengeId, code, trustDevice: true },
    });
    expect(verify.status).toBe(200);
    const verifyBody = await responseJson<{
      data: { user: { id: string }; session: { current: boolean } };
    }>(verify);
    expect(verifyBody.data.user.id).toBe(setup.userId);
    expect(verifyBody.data.session.current).toBe(true);
    expect(mobile.cookies['__Host-pos_session']).toBeDefined();
    await mobile.refreshCsrf();
    const me = await mobile.request('/auth/me');
    expect(me.status).toBe(200);

    const devices = await mobile.request('/auth/devices');
    expect(devices.status).toBe(200);
    const deviceList = await responseJson<{ data: Array<{ current: boolean; name: string }> }>(
      devices,
    );
    expect(
      deviceList.data.some((device) => device.current && device.name === 'Chrome · Android'),
    ).toBe(true);

    const reuse = await mobile.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId: emailChallenge.challengeId, code, trustDevice: false },
    });
    expect(reuse.status).toBe(401);

    const audit = await all<{ after_json: string | null }>('SELECT after_json FROM audit_log');
    for (const row of audit) {
      expect(row.after_json ?? '').not.toContain(code);
    }
    expect(
      audit.some(
        (row) => row.after_json?.includes('via') && row.after_json.includes('mobile_google'),
      ),
    ).toBe(true);
  });

  it('reenvia novo código invalidando apenas o anterior e preserva outras sessões', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);
    const mobile = await newClient('198.51.100.41', 'Mozilla/5.0 (iPhone) Mobile', {
      ...GOOGLE_ENV,
      ...BREVO_ENV,
    });
    const start = await startGoogle(mobile, control, { deviceType: 'mobile' });
    await googleCallback(mobile, start.state);
    const complete = await completeGoogle(mobile);
    const firstBody = await responseJson<{
      data: { status: string; email: { challengeId: string } };
    }>(complete);
    const challengeId = firstBody.data.email.challengeId;
    const firstCode = extractCode(control.emails[0]!.text);

    const resend = await mobile.request('/auth/email/resend', {
      method: 'POST',
      json: { challengeId },
    });
    expect(resend.status).toBe(200);
    expect(control.emails).toHaveLength(2);
    const secondCode = extractCode(control.emails[1]!.text);
    if (secondCode === firstCode) {
      // Colisão de CSPRNG é possível em teoria (~1e-6); força um novo reenvio.
      const again = await mobile.request('/auth/email/resend', {
        method: 'POST',
        json: { challengeId },
      });
      expect(again.status).toBe(200);
    }
    const finalCode = extractCode(control.emails.at(-1)!.text);

    const oldVerify = await mobile.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId, code: firstCode, trustDevice: false },
    });
    expect(oldVerify.status).toBe(401);

    const newVerify = await mobile.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId, code: finalCode, trustDevice: false },
    });
    expect(newVerify.status).toBe(200);
    expect(newVerify.headers.getSetCookie()).toEqual(
      expect.arrayContaining([expect.stringContaining('__Host-pos_session=')]),
    );

    // Sessão existente do setup continua válida.
    const setupMe = await setup.client.request('/auth/me');
    expect(setupMe.status).toBe(200);
    // Dispositivo não confiável não entra na lista.
    await mobile.refreshCsrf();
    const devices = await mobile.request('/auth/devices');
    expect((await responseJson<{ data: unknown[] }>(devices)).data).toEqual([]);
  });

  it('rejeita código expirado, bloqueia após tentativas e respeita limite de envio', async () => {
    const control = newControl();
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);

    const createChallenge = async (ip: string) => {
      const client = await newClient(ip, 'Mozilla/5.0 (iPhone) Mobile', {
        ...GOOGLE_ENV,
        ...BREVO_ENV,
      });
      const start = await startGoogle(client, control, { deviceType: 'mobile' });
      await googleCallback(client, start.state);
      const complete = await completeGoogle(client);
      const body = await responseJson<{
        data: { status: string; email: { challengeId: string } };
      }>(complete);
      expect(body.data.status).toBe('email_required');
      return {
        client,
        challengeId: body.data.email.challengeId,
        code: extractCode(control.emails.at(-1)!.text),
      };
    };

    // Expirado.
    const expired = await createChallenge('198.51.100.51');
    await run(
      "UPDATE email_login_challenges SET created_at = '2000-01-01T00:00:00.000Z', expires_at = '2000-01-02T00:00:00.000Z' WHERE id = ?",
      expired.challengeId,
    );
    const expiredVerify = await expired.client.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId: expired.challengeId, code: expired.code, trustDevice: false },
    });
    expect(expiredVerify.status).toBe(401);

    // Máximo de tentativas: 5 erros bloqueiam mesmo o código correto.
    const limited = await createChallenge('198.51.100.52');
    const wrong = limited.code === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await limited.client.request('/auth/email/verify', {
        method: 'POST',
        json: { challengeId: limited.challengeId, code: wrong, trustDevice: false },
      });
      expect([401, 429]).toContain(response.status);
    }
    expect(
      (
        await first<{ attempts: number }>(
          'SELECT attempts FROM email_login_challenges WHERE id = ?',
          limited.challengeId,
        )
      ).attempts,
    ).toBe(5);
    const freshIp = await newClient('198.51.100.53');
    const afterLimit = await freshIp.request('/auth/email/verify', {
      method: 'POST',
      json: { challengeId: limited.challengeId, code: limited.code, trustDevice: false },
    });
    expect(afterLimit.status).toBe(401);
    expect((await all<{ id: string }>('SELECT id FROM sessions')).length).toBeGreaterThan(0);

    // Limite de envio (reenvio) por IP: 5 por janela.
    const sender = await newClient('198.51.100.60', 'Mozilla/5.0 (iPhone) Mobile', {
      ...GOOGLE_ENV,
      ...BREVO_ENV,
    });
    const start = await startGoogle(sender, control, { deviceType: 'mobile' });
    await googleCallback(sender, start.state);
    const complete = await completeGoogle(sender);
    const senderChallenge = (
      await responseJson<{
        data: { email: { challengeId: string } };
      }>(complete)
    ).data.email.challengeId;
    let last = 0;
    for (let index = 0; index < 6; index += 1) {
      const response = await sender.request('/auth/email/resend', {
        method: 'POST',
        json: { challengeId: senderChallenge },
      });
      last = response.status;
      if (response.status === 429) break;
      expect(response.status).toBe(200);
    }
    expect(last).toBe(429);
  });

  it('sem provedor de e-mail falha fechado (503), sem simular envio, e preserva passkey existente', async () => {
    const control = newControl();
    control.brevoEnabled = false;
    installFetchMock(control);
    const setup = await performSetup();
    setup.client.env = { ...GOOGLE_ENV };
    await linkGoogleOwner(setup.client, control);

    const mobile = await newClient('198.51.100.70', 'Mozilla/5.0 (iPhone) Mobile', {
      ...GOOGLE_ENV,
    });
    const start = await startGoogle(mobile, control, { deviceType: 'mobile' });
    await googleCallback(mobile, start.state);
    const complete = await completeGoogle(mobile);
    expect(complete.status).toBe(503);
    const text = await complete.text();
    expect(text).toContain('indisponível');
    expect(await all('SELECT id FROM email_login_challenges')).toEqual([]);
    expect(control.emails).toEqual([]);
    expect(mobile.cookies['__Host-pos_session']).toBeUndefined();

    // Desktop sem celular confiável também não recebe sessão nem fallback inseguro.
    const desktop = await newClient('203.0.113.70');
    desktop.env = { ...GOOGLE_ENV };
    const desktopStart = await startGoogle(desktop, control, { deviceType: 'desktop' });
    await googleCallback(desktop, desktopStart.state);
    const desktopComplete = await completeGoogle(desktop);
    expect(desktopComplete.status).toBe(503);
    expect(desktop.cookies['__Host-pos_session']).toBeUndefined();

    // Autenticação existente continua funcional.
    const fallbackClient = await newClient('203.0.113.71');
    const fallbackLogin = await loginWith(fallbackClient, setup.authenticator);
    expect(fallbackLogin.status).toBe(200);
    const me = await fallbackClient.request('/auth/me');
    expect(me.status).toBe(200);
  });
});

describe('dispositivos confiáveis, sessões e revogação', () => {
  it('lista, revoga dispositivo e encerra outras sessões sem invalidar a atual', async () => {
    const setup = await performSetup();
    const second = await newClient('203.0.113.101', 'Mozilla/5.0 (Macintosh) Safari/18');
    expect((await loginWith(second, setup.authenticator)).status).toBe(200);
    expect((await loginWith(setup.client, setup.authenticator)).status).toBe(200);

    const registerSetup = await setup.client.request('/auth/devices', {
      method: 'POST',
      json: { name: 'Desktop principal', confirm: true },
    });
    expect(registerSetup.status).toBe(201);
    const registerSecond = await second.request('/auth/devices', {
      method: 'POST',
      json: { name: 'Notebook', confirm: true },
    });
    expect(registerSecond.status).toBe(201);

    const list = await setup.client.request('/auth/devices');
    const listBody = await responseJson<{
      data: Array<{ id: string; name: string; current: boolean }>;
    }>(list);
    expect(listBody.data.map((device) => device.name).sort()).toEqual([
      'Desktop principal',
      'Notebook',
    ]);
    expect(listBody.data.filter((device) => device.current)).toHaveLength(1);

    const secondDevice = listBody.data.find((device) => device.name === 'Notebook')!;
    const revoke = await setup.client.request(`/auth/devices/${secondDevice.id}`, {
      method: 'DELETE',
    });
    expect(revoke.status).toBe(200);
    const afterRevoke = await setup.client.request('/auth/devices');
    expect(
      (await responseJson<{ data: Array<{ id: string }> }>(afterRevoke)).data.map((d) => d.id),
    ).not.toContain(secondDevice.id);

    const revokeOthers = await setup.client.request('/auth/sessions/revoke-others', {
      method: 'POST',
      json: {},
    });
    expect(revokeOthers.status).toBe(200);
    const revoked = await responseJson<{ data: { revokedCount: number } }>(revokeOthers);
    expect(revoked.data.revokedCount).toBeGreaterThanOrEqual(1);
    expect((await second.request('/auth/me')).status).toBe(401);
    expect((await setup.client.request('/auth/me')).status).toBe(200);
    const audit = await all<{ entity_type: string; action: string; after_json: string | null }>(
      'SELECT entity_type, action, after_json FROM audit_log',
    );
    expect(
      audit.some(
        (row) =>
          row.entity_type === 'trusted_device' && row.after_json?.includes('revoked') === true,
      ),
    ).toBe(true);
    expect(
      audit.some(
        (row) =>
          row.entity_type === 'session' &&
          row.action === 'session_revoke' &&
          row.after_json?.includes('revoke_others') === true,
      ),
    ).toBe(true);
  });

  it('recuperação existente continua funcionando e revoga sessões e dispositivos confiáveis', async () => {
    const setup = await performSetup();
    const register = await setup.client.request('/auth/devices', {
      method: 'POST',
      json: { name: 'Dispositivo anterior', confirm: true },
    });
    expect(register.status).toBe(201);
    expect(
      (
        await first<{ count: number }>(
          'SELECT COUNT(*) AS count FROM trusted_devices WHERE revoked_at IS NULL',
        )
      ).count,
    ).toBe(1);

    const code = setup.recoveryCodes[0]!;
    const recoveryClient = await newClient('203.0.113.111');
    const verify = await recoveryClient.request('/auth/recovery/verify', {
      method: 'POST',
      json: { code },
    });
    expect(verify.status).toBe(200);
    const verifyBody = await responseJson<{ data: { recoveryToken: string } }>(verify);
    const registerOptions = await recoveryClient.request('/auth/recovery/register/options', {
      method: 'POST',
      json: { recoveryToken: verifyBody.data.recoveryToken },
    });
    expect(registerOptions.status).toBe(200);
    expect(
      (
        await first<{ count: number }>(
          'SELECT COUNT(*) AS count FROM sessions WHERE revoked_at IS NULL AND user_id = ?',
          setup.userId,
        )
      ).count,
    ).toBe(0);
    expect(
      (
        await first<{ count: number }>(
          'SELECT COUNT(*) AS count FROM trusted_devices WHERE revoked_at IS NULL',
        )
      ).count,
    ).toBe(0);
    expect(
      (
        await first<{ count: number }>(
          'SELECT COUNT(*) AS count FROM passkeys WHERE user_id = ?',
          setup.userId,
        )
      ).count,
    ).toBe(1);
    const recoveryAudit = await all<{ after_json: string | null }>(
      "SELECT after_json FROM audit_log WHERE entity_type = 'user' AND action = 'update'",
    );
    expect(recoveryAudit.some((row) => row.after_json?.includes('securityReset') === true)).toBe(
      true,
    );
  });
});
