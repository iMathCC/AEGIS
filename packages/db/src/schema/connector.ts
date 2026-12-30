import { sql } from 'drizzle-orm';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { nullableTimestamp, timestamp } from './common';
import { users } from './core';

/** Autorização dada a um cliente externo (Claude). Revogar encerra todos os tokens dela. */
export const connectorGrants = sqliteTable(
  'connector_grants',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientName: text('client_name').notNull(),
    scope: text('scope').notNull(),
    createdAt: timestamp('created_at'),
    lastUsedAt: nullableTimestamp('last_used_at'),
    revokedAt: nullableTimestamp('revoked_at'),
  },
  (table) => [
    index('idx_connector_grants_user').on(table.userId),
    check('connector_grants_client', sql`length(${table.clientName}) BETWEEN 1 AND 80`),
    check('connector_grants_scope', sql`length(${table.scope}) BETWEEN 1 AND 80`),
  ],
);

/** Código, token de acesso e de renovação. Só o SHA-256 é gravado; o valor nunca. */
export const connectorTokens = sqliteTable(
  'connector_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    grantId: text('grant_id')
      .notNull()
      .references(() => connectorGrants.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['code', 'access', 'refresh'] }).notNull(),
    /** Só no código: desafio PKCE (S256) e endereço de retorno a conferir na troca. */
    codeChallenge: text('code_challenge'),
    redirectUri: text('redirect_uri'),
    expiresAt: text('expires_at').notNull(),
    usedAt: nullableTimestamp('used_at'),
    createdAt: timestamp('created_at'),
  },
  (table) => [
    index('idx_connector_tokens_grant').on(table.grantId),
    index('idx_connector_tokens_expires').on(table.expiresAt),
    check('connector_tokens_hash_length', sql`length(${table.tokenHash}) = 64`),
    check('connector_tokens_kind', sql`${table.kind} IN ('code','access','refresh')`),
    check(
      'connector_tokens_code_fields',
      sql`(${table.kind} = 'code') = (${table.codeChallenge} IS NOT NULL AND ${table.redirectUri} IS NOT NULL)`,
    ),
  ],
);
