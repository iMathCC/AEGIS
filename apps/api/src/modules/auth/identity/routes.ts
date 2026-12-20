import { forbidden, summarizeUserAgent } from '@personal-os/domain';
import {
  approvalApproveRequestSchema,
  approvalPollRequestSchema,
  approvalRejectRequestSchema,
  deviceRegisterRequestSchema,
  emailResendRequestSchema,
  emailVerifyRequestSchema,
  googleCompleteRequestSchema,
  googleStartRequestSchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../../env';
import { authRequired } from '../../../middleware/csrf';
import { jsonOk, parseBody } from '../http';
import { csrfCookie, parseCookies, sessionCookie } from '../security';
import {
  clearGoogleTicketCookie,
  GOOGLE_TICKET_COOKIE,
  IdentityService,
  type IdentityRequestContext,
} from './service';

function service(c: Parameters<typeof jsonOk>[0]): IdentityService {
  const ctx: IdentityRequestContext = {
    db: c.get('db'),
    env: c.env,
    requestId: c.get('requestId'),
    ipHash: c.get('ipHash'),
    userAgent: c.get('userAgent'),
    posVid: c.get('posVid'),
    session: c.get('session'),
  };
  return new IdentityService(ctx);
}

function googleTicketToken(c: Parameters<typeof jsonOk>[0]): string | null {
  const cookies = parseCookies(c.req.header('Cookie') ?? null);
  const value = cookies[GOOGLE_TICKET_COOKIE];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function validatedId(c: Parameters<typeof jsonOk>[0]): string {
  const id = c.req.param('id') ?? '';
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(id)) {
    throw forbidden('Identificador inválido.');
  }
  return id;
}

export const identityRoutes = new Hono<AppEnv>();

identityRoutes.post('/identity/google/start', async (c) => {
  const input = parseBody(c, googleStartRequestSchema);
  return jsonOk(c, await service(c).googleStart(input));
});

identityRoutes.get('/identity/google/callback', async (c) => {
  const result = await service(c).googleCallback({
    code: c.req.query('code') ?? null,
    state: c.req.query('state') ?? null,
    error: c.req.query('error') ?? null,
  });
  c.header('Set-Cookie', result.setCookie ?? clearGoogleTicketCookie(), { append: true });
  c.header('Location', result.redirectPath);
  return c.body(null, 302);
});

identityRoutes.post('/identity/google/complete', async (c) => {
  parseBody(c, googleCompleteRequestSchema);
  const result = await service(c).googleComplete(googleTicketToken(c));
  c.header('Set-Cookie', clearGoogleTicketCookie(), { append: true });
  if (result.issued !== undefined) {
    c.header('Set-Cookie', sessionCookie(result.issued.token), { append: true });
    c.header('Set-Cookie', csrfCookie(result.issued.csrfToken), { append: true });
  }
  return jsonOk(c, result.data);
});

identityRoutes.get('/identity/google', authRequired, async (c) => {
  return jsonOk(c, await service(c).googleIdentity());
});

identityRoutes.get('/approvals', authRequired, async (c) => {
  return jsonOk(c, await service(c).listPendingApprovals());
});

identityRoutes.post('/approvals/poll', async (c) => {
  const input = parseBody(c, approvalPollRequestSchema);
  const result = await service(c).pollApproval(input);
  if (result.issued !== undefined) {
    c.header('Set-Cookie', sessionCookie(result.issued.token), { append: true });
    c.header('Set-Cookie', csrfCookie(result.issued.csrfToken), { append: true });
  }
  return jsonOk(c, result.data);
});

identityRoutes.get('/approvals/:id', authRequired, async (c) => {
  return jsonOk(c, await service(c).getApproval(validatedId(c)));
});

identityRoutes.post('/approvals/:id/approve', authRequired, async (c) => {
  const id = validatedId(c);
  const input = parseBody(c, approvalApproveRequestSchema);
  return jsonOk(c, await service(c).approveMobile(id, input.userCode));
});

identityRoutes.post('/approvals/:id/reject', authRequired, async (c) => {
  const id = validatedId(c);
  parseBody(c, approvalRejectRequestSchema);
  return jsonOk(c, await service(c).rejectMobile(id));
});

identityRoutes.post('/email/resend', async (c) => {
  const input = parseBody(c, emailResendRequestSchema);
  return jsonOk(c, await service(c).resendEmailCode(input.challengeId));
});

identityRoutes.post('/email/verify', async (c) => {
  const input = parseBody(c, emailVerifyRequestSchema);
  const result = await service(c).verifyEmailCode(input);
  c.header('Set-Cookie', sessionCookie(result.issued.token), { append: true });
  c.header('Set-Cookie', csrfCookie(result.issued.csrfToken), { append: true });
  return jsonOk(c, {
    user: {
      id: result.user.id,
      displayName: result.user.displayName,
      timezone: result.user.timezone,
      locale: result.user.locale,
      currency: result.user.currency,
      setupCompletedAt: result.user.setupCompletedAt,
    },
    session: {
      id: result.session.id,
      createdAt: result.session.createdAt,
      lastSeenAt: result.session.lastSeenAt,
      expiresAt: result.session.expiresAt,
      current: true,
      userAgent: summarizeUserAgent(c.get('userAgent')),
    },
  });
});

identityRoutes.get('/devices', authRequired, async (c) => {
  return jsonOk(c, await service(c).listDevices());
});

identityRoutes.post('/devices', authRequired, async (c) => {
  const input = parseBody(c, deviceRegisterRequestSchema);
  return jsonOk(c, await service(c).registerDevice(input.name), 201);
});

identityRoutes.delete('/devices/:id', authRequired, async (c) => {
  return jsonOk(c, await service(c).revokeDevice(validatedId(c)));
});

identityRoutes.post('/sessions/revoke-others', authRequired, async (c) => {
  parseBody(c, googleCompleteRequestSchema);
  return jsonOk(c, await service(c).revokeOtherSessions());
});
