import { forbidden, hasRecentAuth, validationError } from '@personal-os/domain';
import { connectorAuthorizationSchema, type ConnectorStatusDto } from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import { requestContext } from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody } from '../auth/http';
import { CLIENT_ID, REDIRECT_URIS, connectorEnabled, connectorOrigin, mcpUrl } from './config';
import { createGrant, listGrants, revokeGrant } from './grants';
import { requireConnector } from './routes';

/** Telas do dono: sessão, CSRF e Origin valem como no resto do app. */
export const connectorManagementRoutes = new Hono<AppEnv>();
connectorManagementRoutes.use('*', authRequired);

connectorManagementRoutes.get('/', async (c) => {
  const enabled = connectorEnabled(c.env);
  const status: ConnectorStatusDto = {
    enabled,
    url: enabled ? mcpUrl(c.env) : null,
    // Desligar não apaga autorizações: continuam visíveis para revogar.
    grants: await listGrants(requestContext(c)),
  };
  return jsonOk(c, status);
});

connectorManagementRoutes.post('/authorizations', requireConnector, async (c) => {
  const input = parseBody(c, connectorAuthorizationSchema);
  // Comparação exata: um endereço de retorno frouxo entregaria o código a terceiros.
  if (input.client_id !== CLIENT_ID || !REDIRECT_URIS.includes(input.redirect_uri)) {
    throw validationError('Aplicativo ou endereço de retorno não reconhecido.');
  }
  if (input.resource !== undefined && input.resource !== mcpUrl(c.env)) {
    throw validationError('O pedido é para outro serviço.');
  }
  const session = c.get('session');
  if (session === null || !hasRecentAuth(session.lastReauthenticatedAt, Date.now())) {
    throw forbidden('Reautenticação recente necessária.');
  }
  const code = await createGrant(requestContext(c), {
    scopes: input.allowWrite ? ['aegis:read', 'aegis:write'] : ['aegis:read'],
    codeChallenge: input.code_challenge,
    redirectUri: input.redirect_uri,
  });
  const target = new URL(input.redirect_uri);
  target.searchParams.set('code', code);
  target.searchParams.set('iss', connectorOrigin(c.env));
  if (input.state !== undefined) target.searchParams.set('state', input.state);
  return jsonOk(c, { redirectTo: target.toString() }, 201);
});

connectorManagementRoutes.delete('/grants/:id', async (c) => {
  await revokeGrant(requestContext(c), c.req.param('id'));
  return jsonOk(c, { revoked: true });
});
