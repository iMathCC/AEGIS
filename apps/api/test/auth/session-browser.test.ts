import { beforeEach, describe, expect, it } from 'vitest';
import { all, run } from '../db/helpers';
import {
  bodyOf,
  loginWith,
  newClient,
  performSetup,
  resetAuthDatabase,
  type Client,
} from './helpers';

/** O cliente de `performSetup` usa Firefox no Linux; o segundo aparelho é um iPhone. */
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1 Version/18.0 Safari/605.1';
const UNKNOWN = 'Dispositivo desconhecido';

interface Listed {
  current: boolean;
  userAgent: string;
}

async function labels(client: Client): Promise<{ current?: string; other?: string }> {
  const response = await client.request('/auth/sessions');
  expect(response.status).toBe(200);
  const { data } = await bodyOf<{ data: Listed[] }>(response);
  expect(data).toHaveLength(2);
  return {
    current: data.find((item) => item.current)?.userAgent,
    other: data.find((item) => !item.current)?.userAgent,
  };
}

describe('navegador na lista de sessões', () => {
  let desktop: Client;
  let phone: Client;

  beforeEach(async () => {
    await resetAuthDatabase();
    const setup = await performSetup();
    desktop = setup.client;
    phone = await newClient('203.0.113.70', IPHONE);
    expect((await loginWith(phone, setup.authenticator)).status).toBe(200);
  });

  it('cada sessão mostra o próprio navegador, seja quem for que consulta', async () => {
    expect(await labels(desktop)).toEqual({ current: 'Firefox · Linux', other: 'Safari · iOS' });
    expect(await labels(phone)).toEqual({ current: 'Safari · iOS', other: 'Firefox · Linux' });
  });

  it('cadastro e login gravam só o resumo, nunca o User-Agent completo', async () => {
    const rows = await all<Record<string, unknown>>('SELECT * FROM sessions ORDER BY created_at');
    expect(rows.map((row) => row.user_agent_summary)).toEqual(['Firefox · Linux', 'Safari · iOS']);
    expect(JSON.stringify(rows)).not.toMatch(/Mozilla|AppleWebKit|X11/);
  });

  it('sessão antiga: resumo atual só quando o hash coincide', async () => {
    await run('UPDATE sessions SET user_agent_summary = NULL');
    expect(await labels(desktop)).toEqual({ current: 'Firefox · Linux', other: UNKNOWN });
    expect(await labels(phone)).toEqual({ current: 'Safari · iOS', other: UNKNOWN });
  });

  it('sessão antiga sem hash fica como desconhecida, mesmo a atual', async () => {
    await run('UPDATE sessions SET user_agent_summary = NULL, user_agent_hash = NULL');
    expect(await labels(desktop)).toEqual({ current: UNKNOWN, other: UNKNOWN });
  });
});
