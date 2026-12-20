import { dependencyUnavailable, unauthenticated } from '@personal-os/domain';
import type { Env } from '../../../env';
import { base64UrlToBytes, constantTimeEqual, pkceS256 } from '../security';

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'] as const;
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_SCOPES = 'openid email profile';

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleIdentityClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

interface JwksKey {
  kty: string;
  kid?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
}

interface JwksResponse {
  keys?: JwksKey[];
}

let jwksCache: { fetchedAt: number; keys: JwksKey[] } | null = null;
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;

export function googleConfig(env: Env): GoogleConfig {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  const redirectUri = env.GOOGLE_REDIRECT_URI;
  if (
    typeof clientId !== 'string' ||
    clientId.length === 0 ||
    typeof clientSecret !== 'string' ||
    clientSecret.length === 0 ||
    typeof redirectUri !== 'string' ||
    redirectUri.length === 0
  ) {
    throw dependencyUnavailable('Login com Google não configurado neste ambiente.');
  }
  return { clientId, clientSecret, redirectUri };
}

export function googleConfigured(env: Env): boolean {
  try {
    googleConfig(env);
    return true;
  } catch {
    return false;
  }
}

export async function buildGoogleAuthorizationUrl(input: {
  config: GoogleConfig;
  state: string;
  nonce: string;
  codeVerifier: string;
}): Promise<string> {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', input.config.clientId);
  url.searchParams.set('redirect_uri', input.config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_SCOPES);
  url.searchParams.set('state', input.state);
  url.searchParams.set('nonce', input.nonce);
  url.searchParams.set('code_challenge', await pkceS256(input.codeVerifier));
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('access_type', 'online');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

function decodeJsonSegment(segment: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      throw new Error('segmento não é objeto');
    }
    return value as Record<string, unknown>;
  } catch {
    throw unauthenticated('Token de identidade inválido.');
  }
}

async function fetchJwks(): Promise<JwksKey[]> {
  const now = Date.now();
  if (jwksCache !== null && now - jwksCache.fetchedAt < JWKS_CACHE_TTL_MS) {
    return jwksCache.keys;
  }
  const response = await fetch(GOOGLE_JWKS_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw dependencyUnavailable('Não foi possível consultar as chaves do Google.');
  }
  const body = (await response.json()) as JwksResponse;
  const keys = Array.isArray(body.keys) ? body.keys : [];
  if (keys.length === 0) {
    throw dependencyUnavailable('Chaves do Google indisponíveis.');
  }
  jwksCache = { fetchedAt: now, keys };
  return keys;
}

function audienceMatches(aud: unknown, clientId: string): boolean {
  if (typeof aud === 'string') return aud === clientId;
  if (Array.isArray(aud)) return aud.some((value) => value === clientId);
  return false;
}

function numericDate(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Valida um ID token do Google: assinatura RS256 via JWKS oficial, issuer,
 * audience, expiração, nonce e e-mail verificado. Nenhum dado do frontend é
 * aceito como prova de identidade.
 */
export async function verifyGoogleIdToken(input: {
  idToken: string;
  config: GoogleConfig;
  expectedNonce: string;
  nowMs?: number;
}): Promise<GoogleIdentityClaims> {
  const nowMs = input.nowMs ?? Date.now();
  const parts = input.idToken.split('.');
  if (parts.length !== 3) throw unauthenticated('Token de identidade inválido.');
  const [headerSegment, payloadSegment, signatureSegment] = parts as [string, string, string];
  if (input.idToken.length > 16_384) throw unauthenticated('Token de identidade inválido.');

  const header = decodeJsonSegment(headerSegment);
  const payload = decodeJsonSegment(payloadSegment);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || header.kid.length === 0) {
    throw unauthenticated('Algoritmo de token não aceito.');
  }

  const keys = await fetchJwks();
  const jwk = keys.find(
    (key) =>
      key.kid === header.kid &&
      key.kty === 'RSA' &&
      (key.alg === undefined || key.alg === 'RS256') &&
      (key.use === undefined || key.use === 'sig') &&
      typeof key.n === 'string' &&
      typeof key.e === 'string',
  );
  if (jwk === undefined) throw unauthenticated('Chave de assinatura desconhecida.');

  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      base64UrlToBytes(signatureSegment),
      new TextEncoder().encode(`${headerSegment}.${payloadSegment}`),
    );
    if (!valid) throw unauthenticated('Assinatura do token inválida.');
  } catch (error) {
    if (error instanceof Error && error.name === 'DomainError') throw error;
    throw unauthenticated('Falha ao verificar assinatura do token.');
  }

  const issuer = payload.iss;
  if (typeof issuer !== 'string' || !GOOGLE_ISSUERS.includes(issuer as never)) {
    throw unauthenticated('Emissor do token inválido.');
  }
  if (!audienceMatches(payload.aud, input.config.clientId)) {
    throw unauthenticated('Destinatário do token inválido.');
  }
  const exp = numericDate(payload.exp);
  const iat = numericDate(payload.iat);
  const clockSkewSeconds = 60;
  if (exp === null || exp * 1000 + clockSkewSeconds * 1000 <= nowMs) {
    throw unauthenticated('Token expirado.');
  }
  if (iat === null || iat * 1000 - clockSkewSeconds * 1000 > nowMs) {
    throw unauthenticated('Token emitido no futuro.');
  }
  if (typeof payload.nonce !== 'string' || !constantTimeEqual(payload.nonce, input.expectedNonce)) {
    throw unauthenticated('Nonce do token inválido.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 255) {
    throw unauthenticated('Identidade sem sujeito estável.');
  }
  if (typeof payload.email !== 'string' || payload.email.length < 3 || payload.email.length > 320) {
    throw unauthenticated('E-mail da identidade ausente.');
  }
  if (payload.email_verified !== true) {
    throw unauthenticated('E-mail do Google não verificado.');
  }

  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name : null,
  };
}

export async function exchangeGoogleCode(input: {
  code: string;
  codeVerifier: string;
  config: GoogleConfig;
}): Promise<string> {
  const body = new URLSearchParams({
    code: input.code,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    redirect_uri: input.config.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: input.codeVerifier,
  });
  let response: Response;
  try {
    response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
  } catch {
    throw dependencyUnavailable('Não foi possível contatar o Google.');
  }
  if (!response.ok) throw unauthenticated('Código de autorização inválido.');
  let parsed: { id_token?: unknown };
  try {
    parsed = (await response.json()) as { id_token?: unknown };
  } catch {
    throw dependencyUnavailable('Resposta inválida do Google.');
  }
  if (typeof parsed.id_token !== 'string' || parsed.id_token.length === 0) {
    throw unauthenticated('Token de identidade ausente.');
  }
  return parsed.id_token;
}

export async function verifyGoogleAuthorizationCode(input: {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
  config: GoogleConfig;
}): Promise<GoogleIdentityClaims> {
  const idToken = await exchangeGoogleCode(input);
  return verifyGoogleIdToken({
    idToken,
    config: input.config,
    expectedNonce: input.expectedNonce,
  });
}
