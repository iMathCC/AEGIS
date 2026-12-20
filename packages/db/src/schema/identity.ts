import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { nullableTimestamp, timestamp } from './common';
import { users } from './core';

/**
 * Identidade federada. O `sub` do Google é a chave estável; o e-mail é apenas
 * um atributo verificado e nunca identifica a conta sozinho.
 */
export const authIdentities = sqliteTable(
  'auth_identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['google'] as const }).notNull(),
    subject: text('subject').notNull(),
    email: text('email').notNull(),
    emailVerified: integer('email_verified').notNull().default(0),
    createdAt: timestamp('created_at'),
    lastLoginAt: nullableTimestamp('last_login_at'),
  },
  (table) => [
    check('auth_identities_provider', sql`${table.provider} = 'google'`),
    check('auth_identities_email_verified', sql`${table.emailVerified} IN (0, 1)`),
    check('auth_identities_subject_length', sql`length(${table.subject}) BETWEEN 1 AND 255`),
    check('auth_identities_email_length', sql`length(${table.email}) BETWEEN 3 AND 320`),
    uniqueIndex('idx_auth_identities_provider_subject').on(table.provider, table.subject),
    // Single-tenant: no máximo uma identidade por provedor para o usuário.
    uniqueIndex('idx_auth_identities_user_provider').on(table.userId, table.provider),
    index('idx_auth_identities_user').on(table.userId),
  ],
);

/**
 * Dispositivo confiável é vinculado ao cookie opaco `pos_vid`, nunca a um
 * token de sessão reutilizável. A aprovação móvel exige que a sessão que
 * aprova pertença a um dispositivo confiável do mesmo usuário.
 */
export const trustedDevices = sqliteTable(
  'trusted_devices',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deviceHash: text('device_hash').notNull(),
    name: text('name').notNull(),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at'),
    trustedAt: timestamp('trusted_at'),
    lastSeenAt: timestamp('last_seen_at'),
    revokedAt: nullableTimestamp('revoked_at'),
  },
  (table) => [
    check('trusted_devices_hash_length', sql`length(${table.deviceHash}) = 64`),
    check('trusted_devices_name_length', sql`length(${table.name}) BETWEEN 1 AND 80`),
    uniqueIndex('idx_trusted_devices_user_hash').on(table.userId, table.deviceHash),
    index('idx_trusted_devices_user').on(table.userId),
    index('idx_trusted_devices_hash').on(table.deviceHash),
  ],
);

/**
 * Transação OIDC: guarda apenas o hash do state e o verifier PKCE selado.
 * Expira em minutos e é consumida uma única vez.
 */
export const oauthTransactions = sqliteTable(
  'oauth_transactions',
  {
    id: text('id').primaryKey(),
    provider: text('provider', { enum: ['google'] as const }).notNull(),
    stateHash: text('state_hash').notNull(),
    nonce: text('nonce').notNull(),
    verifierSealed: text('verifier_sealed').notNull(),
    mode: text('mode', { enum: ['login', 'link'] as const }).notNull(),
    deviceType: text('device_type', { enum: ['desktop', 'mobile'] as const }).notNull(),
    linkUserId: text('link_user_id').references(() => users.id, { onDelete: 'cascade' }),
    redirectUri: text('redirect_uri').notNull(),
    createdAt: timestamp('created_at'),
    expiresAt: text('expires_at').notNull(),
    consumedAt: nullableTimestamp('consumed_at'),
  },
  (table) => [
    check('oauth_transactions_provider', sql`${table.provider} = 'google'`),
    check('oauth_transactions_mode', sql`${table.mode} IN ('login', 'link')`),
    check('oauth_transactions_device_type', sql`${table.deviceType} IN ('desktop', 'mobile')`),
    check('oauth_transactions_state_hash_length', sql`length(${table.stateHash}) = 64`),
    check('oauth_transactions_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
    uniqueIndex('idx_oauth_transactions_state').on(table.stateHash),
    index('idx_oauth_transactions_expiry').on(table.expiresAt),
    index('idx_oauth_transactions_link_user').on(table.linkUserId),
  ],
);

/**
 * Ticket de login emitido após o callback Google. O navegador recebe apenas um
 * token opaco de curta duração; o servidor guarda o hash.
 */
export const loginTickets = sqliteTable(
  'login_tickets',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    purpose: text('purpose', { enum: ['google_login'] as const }).notNull(),
    deviceType: text('device_type', { enum: ['desktop', 'mobile'] as const }).notNull(),
    createdAt: timestamp('created_at'),
    expiresAt: text('expires_at').notNull(),
    consumedAt: nullableTimestamp('consumed_at'),
  },
  (table) => [
    check('login_tickets_purpose', sql`${table.purpose} = 'google_login'`),
    check('login_tickets_device_type', sql`${table.deviceType} IN ('desktop', 'mobile')`),
    check('login_tickets_hash_length', sql`length(${table.tokenHash}) = 64`),
    check('login_tickets_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
    uniqueIndex('idx_login_tickets_hash').on(table.tokenHash),
    index('idx_login_tickets_user').on(table.userId),
    index('idx_login_tickets_expiry').on(table.expiresAt),
  ],
);

/**
 * Solicitação de aprovação móvel. O QR contém apenas o ID público; o segredo
 * de polling fica só com o computador solicitante, e a aprovação exige uma
 * sessão autenticada em dispositivo confiável.
 */
export const mobileAuthRequests = sqliteTable(
  'mobile_auth_requests',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    secretHash: text('secret_hash').notNull(),
    userCode: text('user_code').notNull(),
    status: text('status', {
      enum: ['pending', 'approved', 'rejected', 'consumed', 'expired'] as const,
    })
      .notNull()
      .default('pending'),
    requestingUserAgent: text('requesting_user_agent'),
    requestingIpHash: text('requesting_ip_hash'),
    requestingDeviceHash: text('requesting_device_hash').notNull(),
    createdAt: timestamp('created_at'),
    expiresAt: text('expires_at').notNull(),
    approvedAt: nullableTimestamp('approved_at'),
    approvedBySessionId: text('approved_by_session_id'),
    approvedByDeviceId: text('approved_by_device_id'),
    rejectedAt: nullableTimestamp('rejected_at'),
    consumedAt: nullableTimestamp('consumed_at'),
  },
  (table) => [
    check(
      'mobile_auth_requests_status',
      sql`${table.status} IN ('pending', 'approved', 'rejected', 'consumed', 'expired')`,
    ),
    check('mobile_auth_requests_code_format', sql`length(${table.userCode}) = 6`),
    check('mobile_auth_requests_secret_hash_length', sql`length(${table.secretHash}) = 64`),
    check(
      'mobile_auth_requests_device_hash_length',
      sql`length(${table.requestingDeviceHash}) = 64`,
    ),
    check(
      'mobile_auth_requests_expiry_after_creation',
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
    index('idx_mobile_auth_requests_user_status').on(table.userId, table.status),
    index('idx_mobile_auth_requests_expiry').on(table.expiresAt),
  ],
);

/**
 * Desafio de código por e-mail. O código só existe como hash com pepper do
 * servidor; tentativas e expiração são controladas no próprio registro.
 */
export const emailLoginChallenges = sqliteTable(
  'email_login_challenges',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    createdAt: timestamp('created_at'),
    expiresAt: text('expires_at').notNull(),
    lastSentAt: timestamp('last_sent_at'),
    consumedAt: nullableTimestamp('consumed_at'),
  },
  (table) => [
    check('email_login_challenges_hash_length', sql`length(${table.codeHash}) = 64`),
    check(
      'email_login_challenges_attempts',
      sql`${table.attempts} BETWEEN 0 AND ${table.maxAttempts}`,
    ),
    check('email_login_challenges_max_attempts', sql`${table.maxAttempts} BETWEEN 1 AND 10`),
    check(
      'email_login_challenges_expiry_after_creation',
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
    index('idx_email_login_challenges_user').on(table.userId),
    index('idx_email_login_challenges_expiry').on(table.expiresAt),
  ],
);
