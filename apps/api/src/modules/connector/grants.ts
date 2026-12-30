import { sql } from 'drizzle-orm';
import { batchSql, newId, type Database } from '@personal-os/db';
import { notFound } from '@personal-os/domain';
import { CONNECTOR_SCOPES, type ConnectorGrantDto, type ConnectorScope } from '@personal-os/shared';
import { bytesToBase64Url, constantTimeEqual, randomToken, sha256Hex } from '../auth/security';
import { userAudit, type DeclaredContext } from '../operations/declared';
import { ACCESS_TTL_MS, CLIENT_NAME, CODE_TTL_MS, REFRESH_RACE_MS, REFRESH_TTL_MS } from './config';

const iso = (ms: number) => new Date(ms).toISOString();

export function parseScopes(scope: string): ConnectorScope[] {
  const asked = new Set(scope.split(' '));
  return CONNECTOR_SCOPES.filter((item) => asked.has(item));
}

function insertToken(input: {
  hash: string;
  grantId: string;
  kind: 'code' | 'access' | 'refresh';
  expiresAt: number;
  now: number;
  codeChallenge?: string;
  redirectUri?: string;
}) {
  return sql`INSERT INTO connector_tokens (token_hash, grant_id, kind, code_challenge, redirect_uri, expires_at, created_at)
    VALUES (${input.hash}, ${input.grantId}, ${input.kind}, ${input.codeChallenge ?? null},
      ${input.redirectUri ?? null}, ${iso(input.expiresAt)}, ${iso(input.now)})`;
}

/** Cria a autorização e devolve o código de uso único. Só o dono, com passkey recente, chega aqui. */
export async function createGrant(
  ctx: DeclaredContext,
  input: { scopes: readonly ConnectorScope[]; codeChallenge: string; redirectUri: string },
): Promise<string> {
  const now = Date.parse(ctx.now);
  const id = newId();
  const code = randomToken(32);
  const scope = input.scopes.join(' ');
  await batchSql(ctx.db, [
    sql`INSERT INTO connector_grants (id, user_id, client_name, scope, created_at)
      VALUES (${id}, ${ctx.subject}, ${CLIENT_NAME}, ${scope}, ${ctx.now})`,
    insertToken({
      hash: await sha256Hex(code),
      grantId: id,
      kind: 'code',
      expiresAt: now + CODE_TTL_MS,
      now,
      codeChallenge: input.codeChallenge,
      redirectUri: input.redirectUri,
    }),
    userAudit(ctx, 'connector_grant', id, 'create', { scope }),
  ]);
  return code;
}

export interface TokenPair {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly scope: string;
}

interface ClaimedToken {
  grantId: string;
  scope: string;
  revokedAt: string | null;
  expiresAt: string;
  codeChallenge: string | null;
  redirectUri: string | null;
}

/**
 * Consome código ou token de renovação em uma única instrução: de duas trocas simultâneas, só uma
 * vence. Reapresentar um já usado indica vazamento e revoga a autorização inteira.
 */
async function claim(
  db: Database,
  kind: 'code' | 'refresh',
  token: string,
  now: number,
): Promise<ClaimedToken | null> {
  const hash = await sha256Hex(token);
  const claimed = (await db.all(sql`
    UPDATE connector_tokens SET used_at = ${iso(now)}
    WHERE token_hash = ${hash} AND kind = ${kind} AND used_at IS NULL RETURNING token_hash
  `)) as unknown[];
  const rows = (await db.all(sql`
    SELECT t.grant_id AS "grantId", g.scope, g.revoked_at AS "revokedAt", t.expires_at AS "expiresAt",
      t.code_challenge AS "codeChallenge", t.redirect_uri AS "redirectUri", t.used_at AS "usedAt"
    FROM connector_tokens t INNER JOIN connector_grants g ON g.id = t.grant_id
    WHERE t.token_hash = ${hash} AND t.kind = ${kind} LIMIT 1
  `)) as Array<ClaimedToken & { usedAt: string }>;
  const row = rows[0];
  if (row === undefined) return null;
  if (claimed.length === 0) {
    const race = kind === 'refresh' && now - Date.parse(row.usedAt) <= REFRESH_RACE_MS;
    if (!race) await revokeAfterReuse(db, row.grantId, now);
    return null;
  }
  return row.revokedAt === null && row.expiresAt > iso(now) ? row : null;
}

function revokeStatement(grantId: string, now: string) {
  return sql`UPDATE connector_grants SET revoked_at = ${now} WHERE id = ${grantId} AND revoked_at IS NULL`;
}

async function revokeAfterReuse(db: Database, grantId: string, now: number): Promise<void> {
  await batchSql(db, [revokeStatement(grantId, iso(now))]);
  // Sem token nem identificador de pessoa: só o suficiente para investigar.
  console.warn(JSON.stringify({ level: 'warn', event: 'connector_token_reuse', grantId }));
}

async function issue(db: Database, row: ClaimedToken, now: number): Promise<TokenPair> {
  const accessToken = randomToken(32);
  const refreshToken = randomToken(32);
  const [accessHash, refreshHash] = await Promise.all([
    sha256Hex(accessToken),
    sha256Hex(refreshToken),
  ]);
  const { grantId } = row;
  await batchSql(db, [
    insertToken({ hash: accessHash, grantId, kind: 'access', expiresAt: now + ACCESS_TTL_MS, now }),
    insertToken({
      hash: refreshHash,
      grantId,
      kind: 'refresh',
      expiresAt: now + REFRESH_TTL_MS,
      now,
    }),
    // Usados ficam até vencer, para a detecção de reuso; vencidos não servem para nada.
    sql`DELETE FROM connector_tokens WHERE expires_at < ${iso(now)}`,
  ]);
  return { accessToken, refreshToken, scope: row.scope };
}

async function pkceMatches(verifier: string, challenge: string | null): Promise<boolean> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return (
    challenge !== null && constantTimeEqual(bytesToBase64Url(new Uint8Array(digest)), challenge)
  );
}

export async function exchangeCode(
  db: Database,
  input: { code: string; verifier: string; redirectUri: string },
  now: number,
): Promise<TokenPair | null> {
  // O código é queimado mesmo se o PKCE falhar: não há segunda tentativa de adivinhar.
  const row = await claim(db, 'code', input.code, now);
  if (row === null || row.redirectUri !== input.redirectUri) return null;
  if (!(await pkceMatches(input.verifier, row.codeChallenge))) return null;
  return issue(db, row, now);
}

export async function refreshGrant(
  db: Database,
  token: string,
  now: number,
): Promise<TokenPair | null> {
  const row = await claim(db, 'refresh', token, now);
  return row === null ? null : issue(db, row, now);
}

export interface ConnectorIdentity {
  readonly grantId: string;
  readonly userId: string;
  readonly timezone: string;
  readonly scopes: readonly ConnectorScope[];
}

const LAST_USED_STEP_MS = 60 * 60_000;

/** Valida o token de acesso. Falha não grava nada: inundação anônima não gasta a cota do D1. */
export async function authenticate(
  db: Database,
  token: string,
  now: number,
): Promise<ConnectorIdentity | null> {
  const rows = (await db.all(sql`
    SELECT g.id AS "grantId", g.user_id AS "userId", g.scope, g.last_used_at AS "lastUsedAt", u.timezone
    FROM connector_tokens t
    INNER JOIN connector_grants g ON g.id = t.grant_id AND g.revoked_at IS NULL
    INNER JOIN users u ON u.id = g.user_id
    WHERE t.token_hash = ${await sha256Hex(token)} AND t.kind = 'access' AND t.expires_at > ${iso(now)}
    LIMIT 1
  `)) as Array<{
    grantId: string;
    userId: string;
    scope: string;
    lastUsedAt: string | null;
    timezone: string;
  }>;
  const row = rows[0];
  if (row === undefined) return null;
  if (row.lastUsedAt === null || now - Date.parse(row.lastUsedAt) > LAST_USED_STEP_MS) {
    await batchSql(db, [
      sql`UPDATE connector_grants SET last_used_at = ${iso(now)} WHERE id = ${row.grantId}`,
    ]);
  }
  return {
    grantId: row.grantId,
    userId: row.userId,
    timezone: row.timezone,
    scopes: parseScopes(row.scope),
  };
}

export async function listGrants(ctx: DeclaredContext): Promise<ConnectorGrantDto[]> {
  // Autorização sem token vivo (código nunca trocado, renovação vencida) não dá mais acesso.
  const rows = (await ctx.db.all(sql`
    SELECT g.id, g.client_name AS "clientName", g.scope, g.created_at AS "createdAt",
      g.last_used_at AS "lastUsedAt"
    FROM connector_grants g
    WHERE g.user_id = ${ctx.subject} AND g.revoked_at IS NULL AND EXISTS (
      SELECT 1 FROM connector_tokens t
      WHERE t.grant_id = g.id AND t.used_at IS NULL AND t.expires_at > ${ctx.now}
    )
    ORDER BY g.created_at DESC LIMIT 50
  `)) as Array<Omit<ConnectorGrantDto, 'canWrite'> & { scope: string }>;
  return rows.map(({ scope, ...grant }) => ({
    ...grant,
    canWrite: parseScopes(scope).includes('aegis:write'),
  }));
}

export async function revokeGrant(ctx: DeclaredContext, id: string): Promise<void> {
  const rows = await ctx.db.all(sql`
    SELECT id FROM connector_grants
    WHERE id = ${id} AND user_id = ${ctx.subject} AND revoked_at IS NULL LIMIT 1
  `);
  if (rows.length === 0) throw notFound('Autorização não encontrada.');
  await batchSql(ctx.db, [
    revokeStatement(id, ctx.now),
    userAudit(ctx, 'connector_grant', id, 'update', { revoked: true }),
  ]);
}

/** Sair de todos os dispositivos e recuperar a conta também encerram os conectores. */
export function revokeAllGrantsStatement(userId: string, revokedAt: string) {
  return sql`UPDATE connector_grants SET revoked_at = ${revokedAt}
    WHERE user_id = ${userId} AND revoked_at IS NULL`;
}
