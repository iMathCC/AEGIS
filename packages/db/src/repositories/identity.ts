import { sql, type SQL } from 'drizzle-orm';
import type { Database } from '../client';
import {
  authIdentities,
  emailLoginChallenges,
  loginTickets,
  mobileAuthRequests,
  oauthTransactions,
  trustedDevices,
} from '../schema';

export interface AuthIdentityRow {
  id: string;
  userId: string;
  provider: 'google';
  subject: string;
  email: string;
  emailVerified: number;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface TrustedDeviceRow {
  id: string;
  userId: string;
  deviceHash: string;
  name: string;
  userAgent: string | null;
  createdAt: string;
  trustedAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
}

export interface OAuthTransactionRow {
  id: string;
  provider: 'google';
  stateHash: string;
  nonce: string;
  verifierSealed: string;
  mode: 'login' | 'link';
  deviceType: 'desktop' | 'mobile';
  linkUserId: string | null;
  redirectUri: string;
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

export interface LoginTicketRow {
  id: string;
  userId: string;
  tokenHash: string;
  purpose: 'google_login';
  deviceType: 'desktop' | 'mobile';
  createdAt: string;
  expiresAt: string;
  consumedAt: string | null;
}

export type MobileAuthStatus = 'pending' | 'approved' | 'rejected' | 'consumed' | 'expired';

export interface MobileAuthRequestRow {
  id: string;
  userId: string;
  secretHash: string;
  userCode: string;
  status: MobileAuthStatus;
  requestingUserAgent: string | null;
  requestingIpHash: string | null;
  requestingDeviceHash: string;
  createdAt: string;
  expiresAt: string;
  approvedAt: string | null;
  approvedBySessionId: string | null;
  approvedByDeviceId: string | null;
  rejectedAt: string | null;
  consumedAt: string | null;
}

export interface EmailLoginChallengeRow {
  id: string;
  userId: string;
  email: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  createdAt: string;
  expiresAt: string;
  lastSentAt: string;
  consumedAt: string | null;
}

export function findAuthIdentity(
  db: Database,
  provider: 'google',
  subject: string,
): Promise<AuthIdentityRow | undefined> {
  return db
    .select({
      id: authIdentities.id,
      userId: authIdentities.userId,
      provider: authIdentities.provider,
      subject: authIdentities.subject,
      email: authIdentities.email,
      emailVerified: authIdentities.emailVerified,
      createdAt: authIdentities.createdAt,
      lastLoginAt: authIdentities.lastLoginAt,
    })
    .from(authIdentities)
    .where(sql`${authIdentities.provider} = ${provider} AND ${authIdentities.subject} = ${subject}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function listAuthIdentities(db: Database, userId: string): Promise<AuthIdentityRow[]> {
  return db
    .select({
      id: authIdentities.id,
      userId: authIdentities.userId,
      provider: authIdentities.provider,
      subject: authIdentities.subject,
      email: authIdentities.email,
      emailVerified: authIdentities.emailVerified,
      createdAt: authIdentities.createdAt,
      lastLoginAt: authIdentities.lastLoginAt,
    })
    .from(authIdentities)
    .where(sql`${authIdentities.userId} = ${userId}`);
}

export function insertIdentityStatement(input: {
  id: string;
  userId: string;
  provider: 'google';
  subject: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
}): SQL {
  return sql`INSERT INTO auth_identities
    (id, user_id, provider, subject, email, email_verified, created_at)
    VALUES (${input.id}, ${input.userId}, ${input.provider}, ${input.subject}, ${input.email}, ${input.emailVerified ? 1 : 0}, ${input.createdAt})`;
}

export function markIdentityLoginStatement(id: string, at: string): SQL {
  return sql`UPDATE auth_identities SET last_login_at = ${at} WHERE id = ${id}`;
}

export function findTrustedDeviceByHash(
  db: Database,
  userId: string,
  deviceHash: string,
): Promise<TrustedDeviceRow | undefined> {
  return db
    .select({
      id: trustedDevices.id,
      userId: trustedDevices.userId,
      deviceHash: trustedDevices.deviceHash,
      name: trustedDevices.name,
      userAgent: trustedDevices.userAgent,
      createdAt: trustedDevices.createdAt,
      trustedAt: trustedDevices.trustedAt,
      lastSeenAt: trustedDevices.lastSeenAt,
      revokedAt: trustedDevices.revokedAt,
    })
    .from(trustedDevices)
    .where(
      sql`${trustedDevices.userId} = ${userId} AND ${trustedDevices.deviceHash} = ${deviceHash} AND ${trustedDevices.revokedAt} IS NULL`,
    )
    .limit(1)
    .then((rows) => rows[0]);
}

export function findTrustedDeviceById(
  db: Database,
  userId: string,
  id: string,
): Promise<TrustedDeviceRow | undefined> {
  return db
    .select({
      id: trustedDevices.id,
      userId: trustedDevices.userId,
      deviceHash: trustedDevices.deviceHash,
      name: trustedDevices.name,
      userAgent: trustedDevices.userAgent,
      createdAt: trustedDevices.createdAt,
      trustedAt: trustedDevices.trustedAt,
      lastSeenAt: trustedDevices.lastSeenAt,
      revokedAt: trustedDevices.revokedAt,
    })
    .from(trustedDevices)
    .where(sql`${trustedDevices.userId} = ${userId} AND ${trustedDevices.id} = ${id}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function listTrustedDevices(db: Database, userId: string): Promise<TrustedDeviceRow[]> {
  return db
    .select({
      id: trustedDevices.id,
      userId: trustedDevices.userId,
      deviceHash: trustedDevices.deviceHash,
      name: trustedDevices.name,
      userAgent: trustedDevices.userAgent,
      createdAt: trustedDevices.createdAt,
      trustedAt: trustedDevices.trustedAt,
      lastSeenAt: trustedDevices.lastSeenAt,
      revokedAt: trustedDevices.revokedAt,
    })
    .from(trustedDevices)
    .where(sql`${trustedDevices.userId} = ${userId} AND ${trustedDevices.revokedAt} IS NULL`);
}

export function upsertTrustedDeviceStatement(input: {
  id: string;
  userId: string;
  deviceHash: string;
  name: string;
  userAgent: string | null;
  createdAt: string;
}): SQL {
  return sql`INSERT INTO trusted_devices
    (id, user_id, device_hash, name, user_agent, created_at, trusted_at, last_seen_at)
    VALUES (${input.id}, ${input.userId}, ${input.deviceHash}, ${input.name}, ${input.userAgent}, ${input.createdAt}, ${input.createdAt}, ${input.createdAt})
    ON CONFLICT(user_id, device_hash) DO UPDATE SET
      name = excluded.name,
      user_agent = excluded.user_agent,
      trusted_at = excluded.trusted_at,
      last_seen_at = excluded.last_seen_at,
      revoked_at = NULL`;
}

export function touchTrustedDeviceStatement(id: string, at: string): SQL {
  return sql`UPDATE trusted_devices SET last_seen_at = ${at}
    WHERE id = ${id} AND revoked_at IS NULL`;
}

export function revokeTrustedDeviceStatement(id: string, userId: string, at: string): SQL {
  return sql`UPDATE trusted_devices SET revoked_at = ${at}
    WHERE id = ${id} AND user_id = ${userId} AND revoked_at IS NULL`;
}

/** Revoga todos os dispositivos confiáveis da conta (ex.: após recuperação). */
export function revokeAllTrustedDevicesStatement(userId: string, at: string): SQL {
  return sql`UPDATE trusted_devices SET revoked_at = ${at}
    WHERE user_id = ${userId} AND revoked_at IS NULL`;
}

/** Invalida aprovações pendentes ou aprovadas ainda não consumidas. */
export function rejectOpenMobileAuthRequestsStatement(userId: string, at: string): SQL {
  return sql`UPDATE mobile_auth_requests SET status = 'rejected', rejected_at = ${at}
    WHERE user_id = ${userId} AND status IN ('pending', 'approved')`;
}

/** Invalida códigos de e-mail ainda não consumidos. */
export function consumeOpenEmailChallengesStatement(userId: string, at: string): SQL {
  return sql`UPDATE email_login_challenges SET consumed_at = ${at}
    WHERE user_id = ${userId} AND consumed_at IS NULL`;
}

export function findOAuthTransactionByStateHash(
  db: Database,
  stateHash: string,
): Promise<OAuthTransactionRow | undefined> {
  return db
    .select({
      id: oauthTransactions.id,
      provider: oauthTransactions.provider,
      stateHash: oauthTransactions.stateHash,
      nonce: oauthTransactions.nonce,
      verifierSealed: oauthTransactions.verifierSealed,
      mode: oauthTransactions.mode,
      deviceType: oauthTransactions.deviceType,
      linkUserId: oauthTransactions.linkUserId,
      redirectUri: oauthTransactions.redirectUri,
      createdAt: oauthTransactions.createdAt,
      expiresAt: oauthTransactions.expiresAt,
      consumedAt: oauthTransactions.consumedAt,
    })
    .from(oauthTransactions)
    .where(sql`${oauthTransactions.stateHash} = ${stateHash}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function insertOAuthTransactionStatement(input: {
  id: string;
  provider: 'google';
  stateHash: string;
  nonce: string;
  verifierSealed: string;
  mode: 'login' | 'link';
  deviceType: 'desktop' | 'mobile';
  linkUserId: string | null;
  redirectUri: string;
  createdAt: string;
  expiresAt: string;
}): SQL {
  return sql`INSERT INTO oauth_transactions
    (id, provider, state_hash, nonce, verifier_sealed, mode, device_type, link_user_id, redirect_uri, created_at, expires_at)
    VALUES (${input.id}, ${input.provider}, ${input.stateHash}, ${input.nonce}, ${input.verifierSealed}, ${input.mode}, ${input.deviceType}, ${input.linkUserId}, ${input.redirectUri}, ${input.createdAt}, ${input.expiresAt})`;
}

export function consumeOAuthTransactionStatement(id: string, at: string): SQL {
  return sql`UPDATE oauth_transactions SET consumed_at = ${at}
    WHERE id = ${id} AND consumed_at IS NULL AND expires_at > ${at}`;
}

export function insertLoginTicketStatement(input: {
  id: string;
  userId: string;
  tokenHash: string;
  deviceType: 'desktop' | 'mobile';
  createdAt: string;
  expiresAt: string;
}): SQL {
  return sql`INSERT INTO login_tickets
    (id, user_id, token_hash, purpose, device_type, created_at, expires_at)
    VALUES (${input.id}, ${input.userId}, ${input.tokenHash}, 'google_login', ${input.deviceType}, ${input.createdAt}, ${input.expiresAt})`;
}

export function findLoginTicketByHash(
  db: Database,
  tokenHash: string,
): Promise<LoginTicketRow | undefined> {
  return db
    .select({
      id: loginTickets.id,
      userId: loginTickets.userId,
      tokenHash: loginTickets.tokenHash,
      purpose: loginTickets.purpose,
      deviceType: loginTickets.deviceType,
      createdAt: loginTickets.createdAt,
      expiresAt: loginTickets.expiresAt,
      consumedAt: loginTickets.consumedAt,
    })
    .from(loginTickets)
    .where(sql`${loginTickets.tokenHash} = ${tokenHash}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function consumeLoginTicketStatement(id: string, at: string): SQL {
  return sql`UPDATE login_tickets SET consumed_at = ${at}
    WHERE id = ${id} AND consumed_at IS NULL AND expires_at > ${at}`;
}

export function findMobileAuthRequestById(
  db: Database,
  id: string,
): Promise<MobileAuthRequestRow | undefined> {
  return db
    .select({
      id: mobileAuthRequests.id,
      userId: mobileAuthRequests.userId,
      secretHash: mobileAuthRequests.secretHash,
      userCode: mobileAuthRequests.userCode,
      status: mobileAuthRequests.status,
      requestingUserAgent: mobileAuthRequests.requestingUserAgent,
      requestingIpHash: mobileAuthRequests.requestingIpHash,
      requestingDeviceHash: mobileAuthRequests.requestingDeviceHash,
      createdAt: mobileAuthRequests.createdAt,
      expiresAt: mobileAuthRequests.expiresAt,
      approvedAt: mobileAuthRequests.approvedAt,
      approvedBySessionId: mobileAuthRequests.approvedBySessionId,
      approvedByDeviceId: mobileAuthRequests.approvedByDeviceId,
      rejectedAt: mobileAuthRequests.rejectedAt,
      consumedAt: mobileAuthRequests.consumedAt,
    })
    .from(mobileAuthRequests)
    .where(sql`${mobileAuthRequests.id} = ${id}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function listPendingMobileAuthRequests(
  db: Database,
  userId: string,
): Promise<MobileAuthRequestRow[]> {
  return db
    .select({
      id: mobileAuthRequests.id,
      userId: mobileAuthRequests.userId,
      secretHash: mobileAuthRequests.secretHash,
      userCode: mobileAuthRequests.userCode,
      status: mobileAuthRequests.status,
      requestingUserAgent: mobileAuthRequests.requestingUserAgent,
      requestingIpHash: mobileAuthRequests.requestingIpHash,
      requestingDeviceHash: mobileAuthRequests.requestingDeviceHash,
      createdAt: mobileAuthRequests.createdAt,
      expiresAt: mobileAuthRequests.expiresAt,
      approvedAt: mobileAuthRequests.approvedAt,
      approvedBySessionId: mobileAuthRequests.approvedBySessionId,
      approvedByDeviceId: mobileAuthRequests.approvedByDeviceId,
      rejectedAt: mobileAuthRequests.rejectedAt,
      consumedAt: mobileAuthRequests.consumedAt,
    })
    .from(mobileAuthRequests)
    .where(
      sql`${mobileAuthRequests.userId} = ${userId} AND ${mobileAuthRequests.status} = 'pending' AND ${mobileAuthRequests.expiresAt} > ${new Date(Date.now()).toISOString()}`,
    );
}

export function insertMobileAuthRequestStatement(input: {
  id: string;
  userId: string;
  secretHash: string;
  userCode: string;
  requestingUserAgent: string | null;
  requestingIpHash: string | null;
  requestingDeviceHash: string;
  createdAt: string;
  expiresAt: string;
}): SQL {
  return sql`INSERT INTO mobile_auth_requests
    (id, user_id, secret_hash, user_code, status, requesting_user_agent, requesting_ip_hash, requesting_device_hash, created_at, expires_at)
    VALUES (${input.id}, ${input.userId}, ${input.secretHash}, ${input.userCode}, 'pending', ${input.requestingUserAgent}, ${input.requestingIpHash}, ${input.requestingDeviceHash}, ${input.createdAt}, ${input.expiresAt})`;
}

export function approveMobileAuthRequestStatement(input: {
  id: string;
  at: string;
  sessionId: string;
  deviceId: string;
}): SQL {
  return sql`UPDATE mobile_auth_requests
    SET status = 'approved', approved_at = ${input.at}, approved_by_session_id = ${input.sessionId}, approved_by_device_id = ${input.deviceId}
    WHERE id = ${input.id} AND status = 'pending' AND expires_at > ${input.at}`;
}

export function rejectMobileAuthRequestStatement(id: string, at: string): SQL {
  return sql`UPDATE mobile_auth_requests
    SET status = 'rejected', rejected_at = ${at}
    WHERE id = ${id} AND status = 'pending' AND expires_at > ${at}`;
}

export function consumeMobileAuthRequestStatement(id: string, at: string): SQL {
  return sql`UPDATE mobile_auth_requests SET status = 'consumed', consumed_at = ${at}
    WHERE id = ${id} AND status = 'approved' AND consumed_at IS NULL AND expires_at > ${at}`;
}

export function expireMobileAuthRequestsStatement(nowIso: string): SQL {
  return sql`UPDATE mobile_auth_requests SET status = 'expired'
    WHERE status = 'pending' AND expires_at <= ${nowIso}`;
}

export function insertEmailLoginChallengeStatement(input: {
  id: string;
  userId: string;
  email: string;
  codeHash: string;
  createdAt: string;
  expiresAt: string;
}): SQL {
  return sql`INSERT INTO email_login_challenges
    (id, user_id, email, code_hash, max_attempts, created_at, expires_at, last_sent_at)
    VALUES (${input.id}, ${input.userId}, ${input.email}, ${input.codeHash}, 5, ${input.createdAt}, ${input.expiresAt}, ${input.createdAt})`;
}

export function findEmailLoginChallengeById(
  db: Database,
  id: string,
): Promise<EmailLoginChallengeRow | undefined> {
  return db
    .select({
      id: emailLoginChallenges.id,
      userId: emailLoginChallenges.userId,
      email: emailLoginChallenges.email,
      codeHash: emailLoginChallenges.codeHash,
      attempts: emailLoginChallenges.attempts,
      maxAttempts: emailLoginChallenges.maxAttempts,
      createdAt: emailLoginChallenges.createdAt,
      expiresAt: emailLoginChallenges.expiresAt,
      lastSentAt: emailLoginChallenges.lastSentAt,
      consumedAt: emailLoginChallenges.consumedAt,
    })
    .from(emailLoginChallenges)
    .where(sql`${emailLoginChallenges.id} = ${id}`)
    .limit(1)
    .then((rows) => rows[0]);
}

export function incrementEmailChallengeAttemptStatement(id: string): SQL {
  return sql`UPDATE email_login_challenges SET attempts = attempts + 1
    WHERE id = ${id} AND consumed_at IS NULL AND attempts < max_attempts`;
}

export function rotateEmailChallengeCodeStatement(input: {
  id: string;
  codeHash: string;
  at: string;
  expiresAt: string;
}): SQL {
  return sql`UPDATE email_login_challenges
    SET code_hash = ${input.codeHash}, attempts = 0, expires_at = ${input.expiresAt}, last_sent_at = ${input.at}
    WHERE id = ${input.id} AND consumed_at IS NULL`;
}

export function consumeEmailChallengeStatement(id: string, codeHash: string, at: string): SQL {
  return sql`UPDATE email_login_challenges SET consumed_at = ${at}
    WHERE id = ${id} AND consumed_at IS NULL AND code_hash = ${codeHash} AND expires_at > ${at}`;
}

export function deleteEmailChallengeStatement(id: string): SQL {
  return sql`DELETE FROM email_login_challenges WHERE id = ${id} AND consumed_at IS NULL`;
}
