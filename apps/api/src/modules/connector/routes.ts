import { claimRateLimitSlot, createDb } from '@personal-os/db';
import { RATE_LIMIT_RULES, notFound, windowStartFor } from '@personal-os/domain';
import { CONNECTOR_SCOPES } from '@personal-os/shared';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { AppEnv } from '../../env';
import { hashWithSalt, trustedClientIp } from '../auth/security';
import {
  ACCESS_TTL_MS,
  CLIENT_ID,
  CLIENT_NAME,
  REDIRECT_URIS,
  connectorEnabled,
  connectorOrigin,
  mcpUrl,
} from './config';
import { authenticate, exchangeCode, refreshGrant, type TokenPair } from './grants';
import { PROTOCOL_VERSIONS, handleRpc } from './rpc';

type C = Context<AppEnv>;

export const requireConnector = createMiddleware<AppEnv>(async (c, next) => {
  if (!connectorEnabled(c.env)) throw notFound('Recurso não encontrado.');
  await next();
});

/**
 * Contexto das rotas usadas pelo servidor do Claude. Cookies são ignorados de propósito: aqui só
 * o token vale, então não há sessão a proteger com CSRF.
 */
export const connectorContext = createMiddleware<AppEnv>(async (c, next) => {
  c.set('db', createDb(c.env.DB));
  c.set('session', null);
  c.set('rawBody', '');
  c.set('errorCode', null);
  c.set('authFailure', false);
  c.set('ipHash', await hashWithSalt(trustedClientIp(c.req.raw.headers), c.env.IP_HASH_SALT));
  await next();
});

/** Metadados públicos (RFC 9728 e RFC 8414), servidos na raiz do domínio. */
export const wellKnownRoutes = new Hono<AppEnv>();
wellKnownRoutes.use('*', requireConnector);

const protectedResource = (c: C) =>
  c.json({
    resource: mcpUrl(c.env),
    authorization_servers: [connectorOrigin(c.env)],
    scopes_supported: CONNECTOR_SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'AEGIS',
  });
wellKnownRoutes.get('/oauth-protected-resource', protectedResource);
wellKnownRoutes.get('/oauth-protected-resource/api/connector/mcp', protectedResource);

wellKnownRoutes.get('/oauth-authorization-server', (c) => {
  const origin = connectorOrigin(c.env);
  return c.json({
    issuer: origin,
    authorization_endpoint: `${origin}/conectar`,
    token_endpoint: `${origin}/api/connector/oauth/token`,
    registration_endpoint: `${origin}/api/connector/oauth/register`,
    scopes_supported: CONNECTOR_SCOPES,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
  });
});

export const connectorRoutes = new Hono<AppEnv>();
connectorRoutes.use('*', requireConnector);

const registrationSchema = z.object({ redirect_uris: z.array(z.string().max(500)).min(1).max(10) });

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Registro sem estado: só endereços de retorno do Claude são aceitos, e nada é gravado. */
connectorRoutes.post('/oauth/register', (c) => {
  const parsed = registrationSchema.safeParse(parseJson(c.get('rawBody')));
  if (!parsed.success || !parsed.data.redirect_uris.every((uri) => REDIRECT_URIS.includes(uri))) {
    return c.json(
      { error: 'invalid_redirect_uri', error_description: 'Endereço de retorno não permitido.' },
      400,
    );
  }
  return c.json(
    {
      client_id: CLIENT_ID,
      client_name: CLIENT_NAME,
      redirect_uris: parsed.data.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: CONNECTOR_SCOPES.join(' '),
    },
    201,
  );
});

const token = z.string().min(1).max(200);
const tokenRequestSchema = z.discriminatedUnion('grant_type', [
  z.object({
    grant_type: z.literal('authorization_code'),
    client_id: z.literal(CLIENT_ID),
    code: token,
    code_verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
    redirect_uri: z.string().max(500),
    resource: z.string().max(500).optional(),
  }),
  z.object({
    grant_type: z.literal('refresh_token'),
    client_id: z.literal(CLIENT_ID),
    refresh_token: token,
    resource: z.string().max(500).optional(),
  }),
]);

const oauthError = (c: C, error: string) => c.json({ error }, 400);

connectorRoutes.post('/oauth/token', async (c) => {
  const type = c.req.header('Content-Type') ?? '';
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    return oauthError(c, 'invalid_request');
  }
  const form = new URLSearchParams(c.get('rawBody'));
  const grantType = form.get('grant_type');
  if (grantType !== 'authorization_code' && grantType !== 'refresh_token') {
    return oauthError(c, 'unsupported_grant_type');
  }
  if (form.get('client_id') !== CLIENT_ID) return oauthError(c, 'invalid_client');
  const parsed = tokenRequestSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return oauthError(c, 'invalid_request');
  const input = parsed.data;
  if (input.resource !== undefined && input.resource !== mcpUrl(c.env)) {
    return oauthError(c, 'invalid_target');
  }
  const now = Date.now();
  const pair: TokenPair | null =
    input.grant_type === 'authorization_code'
      ? await exchangeCode(
          c.get('db'),
          { code: input.code, verifier: input.code_verifier, redirectUri: input.redirect_uri },
          now,
        )
      : await refreshGrant(c.get('db'), input.refresh_token, now);
  if (pair === null) return oauthError(c, 'invalid_grant');
  return c.json({
    access_token: pair.accessToken,
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: pair.refreshToken,
    scope: pair.scope,
  });
});

/** Só o 401 com este cabeçalho faz o Claude iniciar a conexão. */
function challenge(c: C, invalid: boolean) {
  const metadata = `${connectorOrigin(c.env)}/.well-known/oauth-protected-resource${new URL(mcpUrl(c.env)).pathname}`;
  c.header(
    'WWW-Authenticate',
    `Bearer ${invalid ? 'error="invalid_token", ' : ''}resource_metadata="${metadata}", scope="${CONNECTOR_SCOPES.join(' ')}"`,
  );
  return c.json({ error: invalid ? 'invalid_token' : 'unauthorized' }, 401);
}

connectorRoutes.post('/mcp', async (c) => {
  // O Claude chama de servidor para servidor. `Origin` indica um navegador: outra página tentando.
  if (c.req.header('Origin') !== undefined) return c.json({ error: 'forbidden_origin' }, 403);
  const match = /^Bearer ([A-Za-z0-9_-]{20,200})$/i.exec(c.req.header('Authorization') ?? '');
  if (match?.[1] === undefined) return challenge(c, false);
  const now = Date.now();
  const identity = await authenticate(c.get('db'), match[1], now);
  if (identity === null) return challenge(c, true);

  const version = c.req.header('MCP-Protocol-Version');
  if (version !== undefined && !PROTOCOL_VERSIONS.includes(version)) {
    return c.json({ error: 'unsupported_protocol_version' }, 400);
  }
  const rule = RATE_LIMIT_RULES.connectorCall;
  const windowStart = windowStartFor(now, rule.windowMs);
  const allowed = await claimRateLimitSlot(c.get('db'), {
    key: `${rule.prefix}:${identity.grantId}`,
    failureKey: `failure:${rule.prefix}:${identity.grantId}`,
    windowStart: new Date(windowStart).toISOString(),
    expiresAt: new Date(windowStart + rule.windowMs).toISOString(),
    limit: rule.limit,
    failureLimit: null,
  });
  if (!allowed) {
    c.header('Retry-After', String(Math.ceil((windowStart + rule.windowMs - now) / 1000)));
    return c.json({ error: 'rate_limited' }, 429);
  }

  const reply = await handleRpc(
    {
      db: c.get('db'),
      // O prefixo distingue, na auditoria, o que veio do conector do que foi feito no app.
      requestId: c.get('requestId').replace(/^req_/, 'mcp_'),
      subject: identity.userId,
      ipHash: c.get('ipHash'),
      now: new Date(now).toISOString(),
      timezone: identity.timezone,
    },
    identity.scopes,
    c.get('rawBody'),
  );
  return reply.body === null ? c.body(null, 202) : c.json(reply.body, reply.status);
});

// Sem fluxo contínuo nem sessão: o transporte é uma requisição, uma resposta.
connectorRoutes.on(['GET', 'DELETE'], '/mcp', (c) => {
  c.header('Allow', 'POST');
  return c.json({ error: 'method_not_allowed' }, 405);
});
