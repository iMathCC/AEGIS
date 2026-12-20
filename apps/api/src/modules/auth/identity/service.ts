import {
  assertRowChangedStatement,
  batchSql,
  consumeEmailChallengeStatement,
  consumeLoginTicketStatement,
  consumeMobileAuthRequestStatement,
  consumeOAuthTransactionStatement,
  deleteEmailChallengeStatement,
  expireMobileAuthRequestsStatement,
  findAuthIdentity,
  findEmailLoginChallengeById,
  findLoginTicketByHash,
  findMobileAuthRequestById,
  findOAuthTransactionByStateHash,
  findTrustedDeviceById,
  findTrustedDeviceByHash,
  findUser,
  guardStatement,
  incrementEmailChallengeAttemptStatement,
  insertEmailLoginChallengeStatement,
  insertIdentityStatement,
  insertLoginTicketStatement,
  insertMobileAuthRequestStatement,
  insertOAuthTransactionStatement,
  insertSessionStatement,
  listActiveSessions,
  listAuthIdentities,
  listPendingMobileAuthRequests,
  listTrustedDevices,
  markIdentityLoginStatement,
  newId,
  rejectMobileAuthRequestStatement,
  revokeSessionStatement,
  revokeTrustedDeviceStatement,
  rotateEmailChallengeCodeStatement,
  sessionLimitGuardStatement,
  type Database,
  type MobileAuthRequestRow,
  type SessionRow,
  type TrustedDeviceRow,
} from '@personal-os/db';
import {
  conflict,
  dependencyUnavailable,
  forbidden,
  hasRecentAuth,
  isSessionActive,
  notFound,
  selectLruRevocations,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_TOKEN_BYTES,
  summarizeUserAgent,
  unauthenticated,
} from '@personal-os/domain';
import type {
  ApprovalPollResponse,
  GoogleCompleteResponse,
  GoogleStartRequest,
  MobileApprovalDto,
  TrustedDeviceDto,
} from '@personal-os/shared';
import { sql, type SQL } from 'drizzle-orm';
import type { Env } from '../../../env';
import {
  allowedOrigins,
  constantTimeEqual,
  createCsrfToken,
  hashWithSalt,
  openSecret,
  randomDigits,
  randomToken,
  sealSecret,
  sha256Hex,
} from '../security';
import { createEmailDelivery } from './email-delivery';
import {
  buildGoogleAuthorizationUrl,
  googleConfig,
  verifyGoogleAuthorizationCode,
  type GoogleIdentityClaims,
} from './oidc';

export const GOOGLE_TICKET_COOKIE = '__Host-pos_google_ticket';
export const OAUTH_TXN_TTL_MS = 10 * 60 * 1000;
export const LOGIN_TICKET_TTL_MS = 5 * 60 * 1000;
export const MOBILE_APPROVAL_TTL_MS = 2 * 60 * 1000;
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;

export interface IdentityRequestContext {
  db: Database;
  env: Env;
  requestId: string;
  ipHash: string | null;
  userAgent: string | null;
  posVid: string;
  session: SessionRow | null;
}

export interface IdentityUser {
  id: string;
  displayName: string;
  timezone: string;
  locale: string;
  currency: string;
  setupCompletedAt: string | null;
}

export interface IssuedSession {
  token: string;
  session: SessionRow;
  csrfToken: string;
}

export interface GoogleCallbackResult {
  redirectPath: string;
  setCookie?: string;
}

export function googleTicketCookie(token: string): string {
  return `${GOOGLE_TICKET_COOKIE}=${encodeURIComponent(token)}; Max-Age=${Math.floor(LOGIN_TICKET_TTL_MS / 1000)}; HttpOnly; Secure; SameSite=Lax; Path=/`;
}

export function clearGoogleTicketCookie(): string {
  return `${GOOGLE_TICKET_COOKIE}=; Max-Age=0; HttpOnly; Secure; SameSite=Lax; Path=/`;
}

function toIso(value: number): string {
  return new Date(value).toISOString();
}

function userDto(user: IdentityUser) {
  return {
    id: user.id,
    displayName: user.displayName,
    timezone: user.timezone,
    locale: user.locale,
    currency: user.currency,
    setupCompletedAt: user.setupCompletedAt,
  };
}

function sessionDto(session: SessionRow, userAgent: string | null, current: boolean) {
  return {
    id: session.id,
    createdAt: session.createdAt,
    lastSeenAt: session.lastSeenAt,
    expiresAt: session.expiresAt,
    current,
    userAgent: summarizeUserAgent(userAgent),
  };
}

function approvalStatus(row: MobileAuthRequestRow, nowMs: number): MobileAuthRequestRow['status'] {
  if (
    (row.status === 'pending' || row.status === 'approved') &&
    Date.parse(row.expiresAt) <= nowMs
  ) {
    return 'expired';
  }
  return row.status;
}

function mobileApprovalDto(row: MobileAuthRequestRow): MobileApprovalDto {
  return {
    id: row.id,
    status: row.status,
    userCode: row.userCode,
    requestingDevice: summarizeUserAgent(row.requestingUserAgent),
    requestingIpHashPrefix: row.requestingIpHash === null ? null : row.requestingIpHash.slice(0, 8),
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}

export class IdentityService {
  constructor(private readonly ctx: IdentityRequestContext) {}

  private get db(): Database {
    return this.ctx.db;
  }

  private get now(): number {
    return Date.now();
  }

  private get appOrigin(): string {
    return allowedOrigins(this.ctx.env)[0] ?? '';
  }

  private audit(input: {
    entityType: string;
    entityId: string;
    action:
      | 'create'
      | 'update'
      | 'delete'
      | 'login'
      | 'logout'
      | 'setup'
      | 'recovery'
      | 'passkey_add'
      | 'passkey_rename'
      | 'passkey_remove'
      | 'session_revoke'
      | 'recovery_regenerate_prepare'
      | 'recovery_regenerate_confirm'
      | 'recovery_regenerate_cancel';
    actorType: 'user' | 'system';
    actorId?: string | null;
    afterJson?: string | null;
  }): SQL {
    return sql`INSERT INTO audit_log
      (entity_type, entity_id, action, actor_type, actor_id, after_json, request_id, ip_hash)
      VALUES (${input.entityType}, ${input.entityId}, ${input.action}, ${input.actorType}, ${input.actorId ?? null}, ${input.afterJson ?? null}, ${this.ctx.requestId}, ${this.ctx.ipHash})`;
  }

  private guard(kind: string, target: string): SQL {
    return guardStatement(kind, target, toIso(this.now + 24 * 60 * 60 * 1000));
  }

  private deviceHash(): Promise<string> {
    return hashWithSalt(this.ctx.posVid, `device:${this.ctx.env.IP_HASH_SALT}`).then(
      (value) => value ?? '',
    );
  }

  private async requireActiveSession(): Promise<SessionRow> {
    const session = this.ctx.session;
    if (session === null || !isSessionActive(session, this.now)) {
      throw unauthenticated();
    }
    return session;
  }

  private async requireUser(id?: string): Promise<IdentityUser> {
    const user = await findUser(this.db);
    if (user === undefined || (id !== undefined && user.id !== id)) {
      throw unauthenticated('Usuário não inicializado.');
    }
    return user;
  }

  private requireRecent(session: SessionRow): void {
    if (!hasRecentAuth(session.lastReauthenticatedAt, this.now)) {
      throw forbidden('Reautenticação recente necessária para esta operação.');
    }
  }

  private async requireTrustedDevice(userId: string): Promise<TrustedDeviceRow> {
    const device = await findTrustedDeviceByHash(this.db, userId, await this.deviceHash());
    if (device === undefined) {
      throw forbidden('Este dispositivo não é confiável para aprovar acessos.');
    }
    return device;
  }

  private async atomicBatch(statements: SQL[]): Promise<unknown[]> {
    try {
      return await batchSql(this.db, statements);
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
        throw conflict('Recurso de uso único já consumido.');
      }
      throw error;
    }
  }

  private async sessionPlan(
    userId: string,
    via: string,
  ): Promise<{ token: string; tokenHash: string; session: SessionRow; statements: SQL[] }> {
    const nowIso = toIso(this.now);
    const active = (await listActiveSessions(this.db, userId)).filter((session) =>
      isSessionActive(session, this.now),
    );
    const revocations = selectLruRevocations(active, this.now);
    const token = randomToken(SESSION_TOKEN_BYTES);
    const tokenHash = await sha256Hex(token);
    const session: SessionRow = {
      id: newId(),
      userId,
      tokenHash,
      createdAt: nowIso,
      lastSeenAt: nowIso,
      expiresAt: toIso(this.now + SESSION_ABSOLUTE_TTL_MS),
      revokedAt: null,
      lastReauthenticatedAt: nowIso,
    };
    const statements: SQL[] = [
      ...revocations.map((id) => revokeSessionStatement(id, nowIso)),
      ...revocations.map((id) =>
        this.audit({
          entityType: 'session',
          entityId: id,
          action: 'session_revoke',
          actorType: 'user',
          actorId: userId,
          afterJson: JSON.stringify({ reason: 'lru' }),
        }),
      ),
      sessionLimitGuardStatement(userId, toIso(this.now + 24 * 60 * 60 * 1000)),
      insertSessionStatement({
        id: session.id,
        userId,
        tokenHash,
        createdAt: nowIso,
        lastSeenAt: nowIso,
        expiresAt: session.expiresAt,
        lastReauthenticatedAt: nowIso,
        userAgentHash: await hashWithSalt(this.ctx.userAgent, this.ctx.env.IP_HASH_SALT),
        ipHash: this.ctx.ipHash,
      }),
      this.audit({
        entityType: 'user',
        entityId: userId,
        action: 'login',
        actorType: 'user',
        actorId: userId,
        afterJson: JSON.stringify({ sessionId: session.id, via }),
      }),
    ];
    return { token, tokenHash, session, statements };
  }

  private async issuedSession(plan: {
    token: string;
    tokenHash: string;
    session: SessionRow;
  }): Promise<IssuedSession> {
    return {
      token: plan.token,
      session: plan.session,
      csrfToken: await createCsrfToken(this.ctx.env.CSRF_SECRET, `session:${plan.tokenHash}`),
    };
  }

  // ---------------------------------------------------------------- Google OIDC

  async googleStart(input: GoogleStartRequest): Promise<{
    authorizationUrl: string;
    expiresAt: string;
  }> {
    const config = googleConfig(this.ctx.env);
    let linkUserId: string | null = null;
    if (input.mode === 'link') {
      const session = await this.requireActiveSession();
      this.requireRecent(session);
      const identities = await listAuthIdentities(this.db, session.userId);
      if (identities.some((identity) => identity.provider === 'google')) {
        throw conflict('Conta Google já vinculada.');
      }
      linkUserId = session.userId;
    }

    const state = randomToken(32);
    const nonce = randomToken(32);
    const codeVerifier = randomToken(48);
    const stateHash = await sha256Hex(state);
    const verifierSealed = await sealSecret(codeVerifier, this.ctx.env.CSRF_SECRET);
    const id = newId();
    const createdAt = toIso(this.now);
    const expiresAt = toIso(this.now + OAUTH_TXN_TTL_MS);
    await this.atomicBatch([
      insertOAuthTransactionStatement({
        id,
        provider: 'google',
        stateHash,
        nonce,
        verifierSealed,
        mode: input.mode,
        deviceType: input.deviceType,
        linkUserId,
        redirectUri: config.redirectUri,
        createdAt,
        expiresAt,
      }),
      this.audit({
        entityType: 'oauth_transaction',
        entityId: id,
        action: 'create',
        actorType: linkUserId === null ? 'system' : 'user',
        actorId: linkUserId,
        afterJson: JSON.stringify({
          provider: 'google',
          mode: input.mode,
          deviceType: input.deviceType,
        }),
      }),
    ]);

    const authorizationUrl = await buildGoogleAuthorizationUrl({
      config,
      state,
      nonce,
      codeVerifier,
    });
    return { authorizationUrl, expiresAt };
  }

  async googleCallback(params: {
    code: string | null;
    state: string | null;
    error: string | null;
  }): Promise<GoogleCallbackResult> {
    const fail = (code: string): GoogleCallbackResult => ({ redirectPath: `/?auth_error=${code}` });
    if (params.error !== null) return fail('google_denied');
    if (params.code === null || params.state === null) return fail('google_invalid');
    let config;
    try {
      config = googleConfig(this.ctx.env);
    } catch {
      return fail('google_unavailable');
    }
    const stateHash = await sha256Hex(params.state);
    const transaction = await findOAuthTransactionByStateHash(this.db, stateHash);
    if (
      transaction === undefined ||
      transaction.consumedAt !== null ||
      Date.parse(transaction.expiresAt) <= this.now
    ) {
      return fail('google_expired');
    }

    try {
      await this.atomicBatch([
        this.guard('oauth-state', transaction.id),
        consumeOAuthTransactionStatement(transaction.id, toIso(this.now)),
        assertRowChangedStatement(),
        this.audit({
          entityType: 'oauth_transaction',
          entityId: transaction.id,
          action: 'update',
          actorType: 'system',
          afterJson: JSON.stringify({ consumed: true }),
        }),
      ]);
    } catch {
      return fail('google_expired');
    }

    let claims: GoogleIdentityClaims;
    try {
      const verifier = await openSecret(transaction.verifierSealed, this.ctx.env.CSRF_SECRET);
      claims = await verifyGoogleAuthorizationCode({
        code: params.code,
        codeVerifier: verifier,
        expectedNonce: transaction.nonce,
        config,
      });
    } catch {
      return fail('google_failed');
    }

    if (transaction.mode === 'link') {
      const session = this.ctx.session;
      if (
        transaction.linkUserId === null ||
        session === null ||
        session.userId !== transaction.linkUserId
      ) {
        return fail('google_session_mismatch');
      }
      const existing = await findAuthIdentity(this.db, 'google', claims.sub);
      if (existing !== undefined) return fail('google_link_conflict');
      const identityId = newId();
      try {
        await this.atomicBatch([
          this.guard('identity-link', transaction.linkUserId),
          insertIdentityStatement({
            id: identityId,
            userId: transaction.linkUserId,
            provider: 'google',
            subject: claims.sub,
            email: claims.email,
            emailVerified: claims.emailVerified,
            createdAt: toIso(this.now),
          }),
          this.audit({
            entityType: 'user',
            entityId: transaction.linkUserId,
            action: 'update',
            actorType: 'user',
            actorId: transaction.linkUserId,
            afterJson: JSON.stringify({
              linkedProvider: 'google',
              emailVerified: true,
              googleEmail: claims.email,
            }),
          }),
        ]);
      } catch {
        return fail('google_link_conflict');
      }
      return { redirectPath: '/configuracoes?google=linked' };
    }

    const identity = await findAuthIdentity(this.db, 'google', claims.sub);
    if (identity === undefined) {
      const user = await findUser(this.db);
      return fail(user === undefined ? 'activation_required' : 'google_link_required');
    }
    const user = await findUser(this.db);
    if (user === undefined || user.id !== identity.userId) return fail('google_failed');

    const ticket = randomToken(32);
    const ticketHash = await sha256Hex(ticket);
    const ticketId = newId();
    try {
      await this.atomicBatch([
        insertLoginTicketStatement({
          id: ticketId,
          userId: identity.userId,
          tokenHash: ticketHash,
          deviceType: transaction.deviceType,
          createdAt: toIso(this.now),
          expiresAt: toIso(this.now + LOGIN_TICKET_TTL_MS),
        }),
        markIdentityLoginStatement(identity.id, toIso(this.now)),
        this.audit({
          entityType: 'auth_identity',
          entityId: identity.id,
          action: 'login',
          actorType: 'user',
          actorId: identity.userId,
          afterJson: JSON.stringify({ provider: 'google', stage: 'ticket_issued' }),
        }),
      ]);
    } catch {
      return fail('google_failed');
    }
    return {
      redirectPath: '/?auth=google_ready',
      setCookie: googleTicketCookie(ticket),
    };
  }

  async googleComplete(ticketToken: string | null): Promise<{
    data: GoogleCompleteResponse;
    issued?: IssuedSession;
    user?: IdentityUser;
  }> {
    if (ticketToken === null) throw unauthenticated('Sessão de login Google ausente.');
    const ticketHash = await sha256Hex(ticketToken);
    const ticket = await findLoginTicketByHash(this.db, ticketHash);
    if (
      ticket === undefined ||
      ticket.consumedAt !== null ||
      Date.parse(ticket.expiresAt) <= this.now
    ) {
      throw unauthenticated('Login Google expirado. Tente novamente.');
    }
    await this.atomicBatch([
      this.guard('login-ticket', ticket.id),
      consumeLoginTicketStatement(ticket.id, toIso(this.now)),
      assertRowChangedStatement(),
      this.audit({
        entityType: 'login_ticket',
        entityId: ticket.id,
        action: 'update',
        actorType: 'system',
        afterJson: JSON.stringify({ consumed: true }),
      }),
    ]);

    const user = await this.requireUser(ticket.userId);
    const identity = (await listAuthIdentities(this.db, user.id)).find(
      (item) => item.provider === 'google',
    );
    if (identity === undefined) throw unauthenticated('Identidade Google não vinculada.');

    if (ticket.deviceType === 'mobile') {
      const email = await this.sendEmailChallenge(user.id, identity.email, 'mobile_google');
      return {
        data: { status: 'email_required', email },
        user,
      };
    }

    const requestingDeviceHash = await this.deviceHash();
    const trusted = await listTrustedDevices(this.db, user.id);
    const hasOtherTrustedDevice = trusted.some(
      (device) => device.deviceHash !== requestingDeviceHash,
    );
    if (!hasOtherTrustedDevice) {
      if (createEmailDelivery(this.ctx.env).configured) {
        const email = await this.sendEmailChallenge(
          user.id,
          identity.email,
          'desktop_no_trusted_device',
        );
        return {
          data: { status: 'email_required', email },
          user,
        };
      }
      throw dependencyUnavailable(
        'Nenhum celular confiável cadastrado e envio de e-mail indisponível. Entre com sua passkey ou recuperação para cadastrar um dispositivo confiável.',
      );
    }

    const request = await this.createApprovalRequest(user.id, requestingDeviceHash);
    return { data: { status: 'approval_required', approval: request }, user };
  }

  async googleIdentity(): Promise<{
    google: {
      provider: 'google';
      email: string;
      linkedAt: string;
      lastLoginAt: string | null;
    } | null;
  }> {
    const session = await this.requireActiveSession();
    const identities = await listAuthIdentities(this.db, session.userId);
    const google = identities.find((identity) => identity.provider === 'google');
    return {
      google:
        google === undefined
          ? null
          : {
              provider: 'google',
              email: google.email,
              linkedAt: google.createdAt,
              lastLoginAt: google.lastLoginAt,
            },
    };
  }

  // ----------------------------------------------------------- Mobile approval

  private async createApprovalRequest(
    userId: string,
    requestingDeviceHash: string,
  ): Promise<{
    requestId: string;
    pollToken: string;
    userCode: string;
    expiresAt: string;
    approvalUrl: string;
  }> {
    const id = newId();
    const pollToken = randomToken(32);
    const userCode = randomDigits(6);
    const createdAt = toIso(this.now);
    const expiresAt = toIso(this.now + MOBILE_APPROVAL_TTL_MS);
    await this.atomicBatch([
      insertMobileAuthRequestStatement({
        id,
        userId,
        secretHash: await sha256Hex(pollToken),
        userCode,
        requestingUserAgent: this.ctx.userAgent,
        requestingIpHash: this.ctx.ipHash,
        requestingDeviceHash,
        createdAt,
        expiresAt,
      }),
      this.audit({
        entityType: 'mobile_auth_request',
        entityId: id,
        action: 'create',
        actorType: 'user',
        actorId: userId,
        afterJson: JSON.stringify({ status: 'pending', expiresAt }),
      }),
    ]);
    return {
      requestId: id,
      pollToken,
      userCode,
      expiresAt,
      approvalUrl: `${this.appOrigin}/approval/${encodeURIComponent(id)}`,
    };
  }

  private async requireMobileRequest(userId: string, id: string): Promise<MobileAuthRequestRow> {
    const request = await findMobileAuthRequestById(this.db, id);
    if (request === undefined || request.userId !== userId) {
      throw notFound('Solicitação não encontrada.');
    }
    return request;
  }

  async listPendingApprovals(): Promise<MobileApprovalDto[]> {
    const session = await this.requireActiveSession();
    await this.requireTrustedDevice(session.userId);
    await this.atomicBatch([expireMobileAuthRequestsStatement(toIso(this.now))]);
    const rows = await listPendingMobileAuthRequests(this.db, session.userId);
    return rows.map((row) => mobileApprovalDto(row));
  }

  async getApproval(id: string): Promise<MobileApprovalDto> {
    const session = await this.requireActiveSession();
    await this.requireTrustedDevice(session.userId);
    const request = await this.requireMobileRequest(session.userId, id);
    return mobileApprovalDto({ ...request, status: approvalStatus(request, this.now) });
  }

  async approveMobile(id: string, userCode: string): Promise<{ approved: true }> {
    const session = await this.requireActiveSession();
    const device = await this.requireTrustedDevice(session.userId);
    const request = await this.requireMobileRequest(session.userId, id);
    if (approvalStatus(request, this.now) !== 'pending') {
      throw conflict('Solicitação expirada ou já processada.');
    }
    if (request.requestingDeviceHash === device.deviceHash) {
      throw forbidden('A aprovação deve ocorrer em outro dispositivo confiável.');
    }
    if (!constantTimeEqual(request.userCode, userCode)) {
      throw forbidden('Código de comparação inválido.');
    }
    const nowIso = toIso(this.now);
    await this.atomicBatch([
      this.guard('approval-decision', id),
      sql`UPDATE mobile_auth_requests
        SET status = 'approved', approved_at = ${nowIso}, approved_by_session_id = ${session.id}, approved_by_device_id = ${device.id}
        WHERE id = ${id} AND status = 'pending' AND expires_at > ${nowIso}`,
      assertRowChangedStatement(),
      this.audit({
        entityType: 'mobile_auth_request',
        entityId: id,
        action: 'update',
        actorType: 'user',
        actorId: session.userId,
        afterJson: JSON.stringify({ status: 'approved', via: 'mobile' }),
      }),
    ]);
    return { approved: true };
  }

  async rejectMobile(id: string): Promise<{ rejected: true }> {
    const session = await this.requireActiveSession();
    await this.requireTrustedDevice(session.userId);
    const request = await this.requireMobileRequest(session.userId, id);
    if (approvalStatus(request, this.now) !== 'pending') {
      throw conflict('Solicitação expirada ou já processada.');
    }
    const nowIso = toIso(this.now);
    await this.atomicBatch([
      this.guard('approval-decision', id),
      rejectMobileAuthRequestStatement(id, nowIso),
      assertRowChangedStatement(),
      this.audit({
        entityType: 'mobile_auth_request',
        entityId: id,
        action: 'update',
        actorType: 'user',
        actorId: session.userId,
        afterJson: JSON.stringify({ status: 'rejected' }),
      }),
    ]);
    return { rejected: true };
  }

  async pollApproval(input: { requestId: string; pollToken: string }): Promise<{
    data: ApprovalPollResponse;
    issued?: IssuedSession;
    user?: IdentityUser;
  }> {
    const request = await findMobileAuthRequestById(this.db, input.requestId);
    if (request === undefined) throw unauthenticated('Solicitação inválida.');
    const tokenHash = await sha256Hex(input.pollToken);
    if (!constantTimeEqual(request.secretHash, tokenHash)) {
      throw unauthenticated('Solicitação inválida.');
    }
    const status = approvalStatus(request, this.now);
    if (status === 'expired') {
      return { data: { status: 'expired' } };
    }
    if (status === 'pending' || status === 'rejected' || status === 'consumed') {
      return { data: { status } };
    }

    const nowIso = toIso(this.now);
    const plan = await this.sessionPlan(request.userId, 'google_mobile_approval');
    try {
      await this.atomicBatch([
        this.guard('mobile-consume', request.id),
        consumeMobileAuthRequestStatement(request.id, nowIso),
        assertRowChangedStatement(),
        this.audit({
          entityType: 'mobile_auth_request',
          entityId: request.id,
          action: 'update',
          actorType: 'system',
          afterJson: JSON.stringify({ status: 'consumed' }),
        }),
        ...plan.statements,
      ]);
    } catch (error) {
      // Outro poll concorrente consumiu a aprovação; não emite segunda sessão.
      const current = await findMobileAuthRequestById(this.db, request.id);
      if (current !== undefined && current.status === 'consumed') {
        return { data: { status: 'consumed' } };
      }
      throw error;
    }
    const user = await this.requireUser(request.userId);
    return {
      data: {
        status: 'approved',
        user: userDto(user),
        session: sessionDto(plan.session, this.ctx.userAgent, true),
      },
      issued: await this.issuedSession(plan),
      user,
    };
  }

  // ------------------------------------------------------------- Email codes

  private codeHash(challengeId: string, code: string): Promise<string> {
    return hashWithSalt(code, `${this.ctx.env.CSRF_SECRET}:email:${challengeId}`).then(
      (value) => value ?? '',
    );
  }

  private async sendEmailChallenge(
    userId: string,
    email: string,
    via: 'mobile_google' | 'desktop_no_trusted_device',
  ): Promise<{
    challengeId: string;
    email: string;
    expiresAt: string;
    delivery: 'sent';
  }> {
    const delivery = createEmailDelivery(this.ctx.env);
    if (!delivery.configured) {
      throw dependencyUnavailable(
        'Envio de e-mail indisponível. Configure um provedor gratuito; a autenticação atual continua funcionando.',
      );
    }
    const id = newId();
    const code = randomDigits(6);
    const createdAt = toIso(this.now);
    const expiresAt = toIso(this.now + EMAIL_CODE_TTL_MS);
    const codeHash = await this.codeHash(id, code);
    await this.atomicBatch([
      insertEmailLoginChallengeStatement({
        id,
        userId,
        email,
        codeHash,
        createdAt,
        expiresAt,
      }),
      this.audit({
        entityType: 'email_login_challenge',
        entityId: id,
        action: 'create',
        actorType: 'user',
        actorId: userId,
        afterJson: JSON.stringify({ delivery: delivery.provider, expiresAt, via }),
      }),
    ]);
    try {
      await delivery.sendLoginCode({
        to: email,
        code,
        expiresMinutes: Math.floor(EMAIL_CODE_TTL_MS / 60_000),
      });
    } catch (error) {
      await this.atomicBatch([deleteEmailChallengeStatement(id)]);
      throw error;
    }
    return { challengeId: id, email, expiresAt, delivery: 'sent' };
  }

  async resendEmailCode(challengeId: string): Promise<{
    challengeId: string;
    expiresAt: string;
    delivery: 'sent';
  }> {
    const delivery = createEmailDelivery(this.ctx.env);
    if (!delivery.configured) {
      throw dependencyUnavailable('Envio de e-mail indisponível.');
    }
    const challenge = await findEmailLoginChallengeById(this.db, challengeId);
    if (
      challenge === undefined ||
      challenge.consumedAt !== null ||
      Date.parse(challenge.expiresAt) <= this.now
    ) {
      throw unauthenticated('Desafio de e-mail expirado. Inicie o login novamente.');
    }
    const code = randomDigits(6);
    const expiresAt = toIso(this.now + EMAIL_CODE_TTL_MS);
    const codeHash = await this.codeHash(challenge.id, code);
    // Envia primeiro: uma falha de entrega não invalida o código anterior.
    await delivery.sendLoginCode({
      to: challenge.email,
      code,
      expiresMinutes: Math.floor(EMAIL_CODE_TTL_MS / 60_000),
    });
    await this.atomicBatch([
      rotateEmailChallengeCodeStatement({
        id: challenge.id,
        codeHash,
        at: toIso(this.now),
        expiresAt,
      }),
      this.audit({
        entityType: 'email_login_challenge',
        entityId: challenge.id,
        action: 'update',
        actorType: 'user',
        actorId: challenge.userId,
        afterJson: JSON.stringify({ delivery: delivery.provider, resent: true }),
      }),
    ]);
    return { challengeId: challenge.id, expiresAt, delivery: 'sent' };
  }

  async verifyEmailCode(input: {
    challengeId: string;
    code: string;
    trustDevice: boolean;
  }): Promise<{
    user: IdentityUser;
    session: SessionRow;
    issued: IssuedSession;
  }> {
    const challenge = await findEmailLoginChallengeById(this.db, input.challengeId);
    if (
      challenge === undefined ||
      challenge.consumedAt !== null ||
      Date.parse(challenge.expiresAt) <= this.now ||
      challenge.attempts >= challenge.maxAttempts
    ) {
      throw unauthenticated('Código inválido ou expirado.');
    }
    const candidate = await this.codeHash(challenge.id, input.code);
    if (!constantTimeEqual(candidate, challenge.codeHash)) {
      await this.atomicBatch([incrementEmailChallengeAttemptStatement(challenge.id)]);
      throw unauthenticated('Código inválido ou expirado.');
    }

    const nowIso = toIso(this.now);
    const plan = await this.sessionPlan(challenge.userId, 'email_code');
    const statements: SQL[] = [
      this.guard('email-code', challenge.id),
      consumeEmailChallengeStatement(challenge.id, challenge.codeHash, nowIso),
      assertRowChangedStatement(),
      this.audit({
        entityType: 'email_login_challenge',
        entityId: challenge.id,
        action: 'update',
        actorType: 'user',
        actorId: challenge.userId,
        afterJson: JSON.stringify({ consumed: true }),
      }),
    ];
    if (input.trustDevice) {
      const deviceHash = await this.deviceHash();
      const deviceId = newId();
      statements.push(
        sql`INSERT INTO trusted_devices
          (id, user_id, device_hash, name, user_agent, created_at, trusted_at, last_seen_at)
          VALUES (${deviceId}, ${challenge.userId}, ${deviceHash}, ${summarizeUserAgent(this.ctx.userAgent)}, ${this.ctx.userAgent}, ${nowIso}, ${nowIso}, ${nowIso})
          ON CONFLICT(user_id, device_hash) DO UPDATE SET
            name = excluded.name,
            user_agent = excluded.user_agent,
            trusted_at = excluded.trusted_at,
            last_seen_at = excluded.last_seen_at,
            revoked_at = NULL`,
        this.audit({
          entityType: 'trusted_device',
          entityId: deviceId,
          action: 'update',
          actorType: 'user',
          actorId: challenge.userId,
          afterJson: JSON.stringify({ trusted: true, via: 'email_code' }),
        }),
      );
    }
    statements.push(...plan.statements);
    await this.atomicBatch(statements);

    const user = await this.requireUser(challenge.userId);
    return {
      user,
      session: plan.session,
      issued: await this.issuedSession(plan),
    };
  }

  // ---------------------------------------------------------------- Devices

  async listDevices(): Promise<TrustedDeviceDto[]> {
    const session = await this.requireActiveSession();
    const currentHash = await this.deviceHash();
    const devices = await listTrustedDevices(this.db, session.userId);
    return devices.map((device) => ({
      id: device.id,
      name: device.name,
      userAgent: summarizeUserAgent(device.userAgent),
      trustedAt: device.trustedAt,
      lastSeenAt: device.lastSeenAt,
      current: device.deviceHash === currentHash,
    }));
  }

  async registerDevice(name: string): Promise<TrustedDeviceDto[]> {
    const session = await this.requireActiveSession();
    this.requireRecent(session);
    const nowIso = toIso(this.now);
    const deviceHash = await this.deviceHash();
    const deviceId = newId();
    await this.atomicBatch([
      sql`INSERT INTO trusted_devices
        (id, user_id, device_hash, name, user_agent, created_at, trusted_at, last_seen_at)
        VALUES (${deviceId}, ${session.userId}, ${deviceHash}, ${name}, ${this.ctx.userAgent}, ${nowIso}, ${nowIso}, ${nowIso})
        ON CONFLICT(user_id, device_hash) DO UPDATE SET
          name = excluded.name,
          user_agent = excluded.user_agent,
          trusted_at = excluded.trusted_at,
          last_seen_at = excluded.last_seen_at,
          revoked_at = NULL`,
      this.audit({
        entityType: 'trusted_device',
        entityId: deviceId,
        action: 'update',
        actorType: 'user',
        actorId: session.userId,
        afterJson: JSON.stringify({ trusted: true }),
      }),
    ]);
    return this.listDevices();
  }

  async revokeDevice(id: string): Promise<{ revoked: true }> {
    const session = await this.requireActiveSession();
    const device = await findTrustedDeviceById(this.db, session.userId, id);
    if (device === undefined || device.revokedAt !== null) {
      throw notFound('Dispositivo não encontrado.');
    }
    await this.atomicBatch([
      revokeTrustedDeviceStatement(id, session.userId, toIso(this.now)),
      this.audit({
        entityType: 'trusted_device',
        entityId: id,
        action: 'update',
        actorType: 'user',
        actorId: session.userId,
        afterJson: JSON.stringify({ revoked: true }),
      }),
    ]);
    return { revoked: true };
  }

  async revokeOtherSessions(): Promise<{ revokedCount: number }> {
    const session = await this.requireActiveSession();
    const nowIso = toIso(this.now);
    const active = await listActiveSessions(this.db, session.userId);
    const others = active.filter(
      (item) => item.id !== session.id && isSessionActive(item, this.now),
    );
    if (others.length === 0) return { revokedCount: 0 };
    await this.atomicBatch([
      ...others.map(
        (item) =>
          sql`UPDATE sessions SET revoked_at = ${nowIso} WHERE id = ${item.id} AND user_id = ${session.userId} AND revoked_at IS NULL`,
      ),
      ...others.map((item) =>
        this.audit({
          entityType: 'session',
          entityId: item.id,
          action: 'session_revoke',
          actorType: 'user',
          actorId: session.userId,
          afterJson: JSON.stringify({ reason: 'revoke_others' }),
        }),
      ),
    ]);
    return { revokedCount: others.length };
  }
}
