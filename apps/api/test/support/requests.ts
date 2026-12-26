import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { performSetup, type Client } from '../auth/helpers';
import { applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  data: T;
  message: string | undefined;
  nextCursor: string | undefined;
}

interface SendOptions {
  json?: unknown;
  version?: number;
  key?: string;
}

/** Cliente autenticado enxuto: chave idempotente nova por padrão, If-Match opcional. */
export function apiFor(client: Client) {
  let sequence = 0;
  return async function send<T = Record<string, unknown>>(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    { json, version, key }: SendOptions = {},
  ): Promise<ApiResult<T>> {
    sequence += 1;
    const mutation = method !== 'GET';
    const response = await client.request(path, {
      method,
      headers: {
        ...(mutation ? { 'Idempotency-Key': key ?? `chave-de-teste-${sequence}-0000` } : {}),
        ...(version === undefined ? {} : { 'If-Match': `"${version}"` }),
      },
      ...(mutation ? { json: json ?? {} } : {}),
    });
    const body = (await response.json()) as {
      data?: T;
      error?: { message?: string };
      meta?: { nextCursor?: string };
    };
    return {
      status: response.status,
      data: body.data as T,
      message: body.error?.message,
      nextCursor: body.meta?.nextCursor,
    };
  };
}

export type Send = ReturnType<typeof apiFor>;

/** Banco vazio com o schema atual, o seed e uma conta autenticada. */
export async function freshApi(): Promise<{ client: Client; send: Send }> {
  await resetDatabase();
  await applyCurrentSchema();
  await executeSql(seedSql);
  const { client } = await performSetup();
  return { client, send: apiFor(client) };
}
