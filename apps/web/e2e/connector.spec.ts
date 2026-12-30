import { createHash } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openNewAccount, resetIsolatedBrowserEnv } from './helpers/browser-env';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(64);

test('conector: autoriza com passkey, registra pelo Claude e revoga', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  await resetIsolatedBrowserEnv();
  await openNewAccount(context, page, {
    displayName: 'Usuário E2E Conector',
    timezone: 'America/Sao_Paulo',
    passkeyName: 'Passkey E2E',
  });
  await page.evaluate(async () => {
    const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).data.csrfToken as string;
    await fetch('/api/v1/habits', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ name: 'Inglês', minimum: '10 minutos' }),
    });
  });

  // Descoberta: o caminho na raiz chega ao Worker, e não ao fallback da SPA.
  const metadata = await (await request.get('/.well-known/oauth-protected-resource')).json();
  expect(new URL(metadata.resource).pathname).toBe('/api/connector/mcp');

  // O retorno iria ao claude.ai: é interceptado aqui, nada sai da máquina.
  await context.route('https://claude.ai/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>retorno</h1>' }),
  );
  const consent = new URLSearchParams({
    response_type: 'code',
    client_id: 'claude',
    redirect_uri: CALLBACK,
    code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    code_challenge_method: 'S256',
    state: 'e2e',
    resource: metadata.resource,
  });
  const opened = await page.goto(`/conectar?${consent.toString()}`);
  expect(opened?.headers()['cross-origin-opener-policy']).toBeUndefined();
  await page.getByRole('button', { name: 'Autorizar com passkey' }).click();
  await page.waitForURL(/claude\.ai\/api\/mcp\/auth_callback/);
  const code = new URL(page.url()).searchParams.get('code') ?? '';

  const token = await request.post('/api/connector/oauth/token', {
    form: {
      grant_type: 'authorization_code',
      client_id: 'claude',
      code,
      code_verifier: VERIFIER,
      redirect_uri: CALLBACK,
    },
  });
  expect(token.status()).toBe(200);
  const { access_token: access } = await token.json();
  const mark = () =>
    request.post('/api/connector/mcp', {
      headers: { Authorization: `Bearer ${access}` },
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'responder_habito', arguments: { habito: 'ingles', situacao: 'feito' } },
      },
    });
  expect((await (await mark()).json()).result.isError).toBe(false);

  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Feito: Inglês. Desfazer' })).toBeVisible();

  await page.goto('/configuracoes');
  await page.getByRole('button', { name: /Revogar Claude/ }).click();
  await expect(page.getByRole('button', { name: /Revogar Claude/ })).toHaveCount(0);
  expect((await mark()).status()).toBe(401);
});
