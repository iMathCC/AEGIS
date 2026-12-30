import type { Env } from '../../env';
import { allowedOrigins } from '../auth/security';

export const MCP_PATH = '/api/connector/mcp';

/**
 * Único cliente aceito. O registro dinâmico devolve sempre esta identidade, sem gravar nada: não
 * há lista de clientes para um estranho inflar nem documento externo para o Worker buscar.
 */
export const CLIENT_ID = 'claude';
export const CLIENT_NAME = 'Claude';
export const REDIRECT_URIS: readonly string[] = ['https://claude.ai/api/mcp/auth_callback'];

export const CODE_TTL_MS = 2 * 60_000;
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 60 * 24 * 60 * 60_000;
/** Repetição de um token de renovação dentro deste prazo é corrida do cliente, não roubo. */
export const REFRESH_RACE_MS = 60_000;

/** Desligado por padrão: sem `CONNECTOR_ENABLED = "true"`, todas as rotas respondem 404. */
export function connectorEnabled(env: Env): boolean {
  return env.CONNECTOR_ENABLED === 'true';
}

export function connectorOrigin(env: Env): string {
  return allowedOrigins(env)[0] ?? '';
}

export function mcpUrl(env: Env): string {
  return `${connectorOrigin(env)}${MCP_PATH}`;
}
