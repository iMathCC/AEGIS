import { addLocalDays, localDateFor } from '@personal-os/domain';
import type { ConnectorStatusDto } from '@personal-os/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { app } from '../../src/app';
import { bytesToBase64Url, sha256Hex } from '../../src/modules/auth/security';
import {
  bodyOf,
  ORIGIN,
  performSetup,
  reauthWith,
  testEnv,
  type Client,
  type SetupResult,
} from '../auth/helpers';
import { applyCurrentSchema, executeSql, first, resetDatabase, run } from '../db/helpers';

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const RESOURCE = `${ORIGIN}/api/connector/mcp`;
const VERIFIER = 'v'.repeat(64);

interface Tokens {
  access_token: string;
  refresh_token: string;
  scope: string;
  expires_in: number;
}
interface ToolReply {
  ok: boolean;
  text: string;
  data: Record<string, unknown>;
}

async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return bytesToBase64Url(new Uint8Array(digest));
}

/** Requisição como o servidor do Claude faz: sem cookie, sem Origin. */
function raw(path: string, init: RequestInit = {}, env: object = {}) {
  return app.request(`${ORIGIN}${path}`, init, { ...testEnv(), ...env });
}
const form = (path: string, fields: Record<string, string>) =>
  raw(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields).toString(),
  });
const tokenRequest = (fields: Record<string, string>) =>
  form('/api/connector/oauth/token', { client_id: 'claude', ...fields });
const refresh = (token: string) =>
  tokenRequest({ grant_type: 'refresh_token', refresh_token: token });

describe('Conector do Claude', () => {
  let setup: SetupResult;
  let client: Client;
  let today: string;

  async function authorization(over: object = {}) {
    return client.request('/connector/authorizations', {
      method: 'POST',
      json: {
        response_type: 'code',
        client_id: 'claude',
        redirect_uri: CALLBACK,
        code_challenge: await challengeOf(VERIFIER),
        code_challenge_method: 'S256',
        state: 'estado-1',
        resource: RESOURCE,
        allowWrite: true,
        ...over,
      },
    });
  }
  async function newCode(over: object = {}): Promise<string> {
    const response = await authorization(over);
    expect(response.status).toBe(201);
    const { data } = await bodyOf<{ data: { redirectTo: string } }>(response);
    return new URL(data.redirectTo).searchParams.get('code') ?? '';
  }
  const exchange = (code: string, over: Record<string, string> = {}) =>
    tokenRequest({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      redirect_uri: CALLBACK,
      resource: RESOURCE,
      ...over,
    });
  async function connect(over: object = {}): Promise<Tokens> {
    const response = await exchange(await newCode(over));
    expect(response.status).toBe(200);
    return bodyOf<Tokens>(response);
  }
  const rpc = (token: string, message: unknown, headers: Record<string, string> = {}) =>
    raw('/api/connector/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...headers,
      },
      body: typeof message === 'string' ? message : JSON.stringify(message),
    });
  async function call(token: string, name: string, args: object = {}): Promise<ToolReply> {
    const response = await rpc(token, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });
    expect(response.status, name).toBe(200);
    const body = await bodyOf<{
      result: { isError: boolean; content: Array<{ text: string }> };
    }>(response);
    const text = body.result.content[0]?.text ?? '';
    const ok = !body.result.isError;
    return { ok, text, data: ok ? (JSON.parse(text) as Record<string, unknown>) : {} };
  }
  async function create(path: string, json: object): Promise<string> {
    const response = await client.request(path, {
      method: 'POST',
      json,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
    expect(response.status, path).toBe(201);
    return (await bodyOf<{ data: { id: string } }>(response)).data.id;
  }
  const count = async (from: string) =>
    (await first<{ n: number }>(`SELECT count(*) AS n FROM ${from}`)).n;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    setup = await performSetup();
    client = setup.client;
    expect((await reauthWith(client, setup.authenticator)).status).toBe(200);
    await run("UPDATE users SET timezone = 'UTC'");
    today = localDateFor(Date.now(), 'UTC');
  });

  describe('desligado', () => {
    it.each([undefined, 'false', '1'])('CONNECTOR_ENABLED=%s responde 404', async (value) => {
      const env = { CONNECTOR_ENABLED: value };
      for (const path of [
        '/.well-known/oauth-protected-resource',
        '/.well-known/oauth-authorization-server',
        '/api/connector/mcp',
      ]) {
        expect((await raw(path, {}, env)).status, path).toBe(404);
      }
      for (const path of ['oauth/register', 'oauth/token', 'mcp']) {
        const response = await raw(`/api/connector/${path}`, { method: 'POST', body: '{}' }, env);
        expect(response.status, path).toBe(404);
      }
    });
  });

  describe('descoberta e registro', () => {
    it('publica os metadados que o Claude usa para conectar', async () => {
      for (const suffix of ['', '/api/connector/mcp']) {
        const response = await raw(`/.well-known/oauth-protected-resource${suffix}`);
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
          resource: RESOURCE,
          authorization_servers: [ORIGIN],
        });
      }
      const server = await raw('/.well-known/oauth-authorization-server');
      expect(server.headers.get('Cache-Control')).toContain('no-store');
      expect(await server.json()).toMatchObject({
        issuer: ORIGIN,
        authorization_endpoint: `${ORIGIN}/conectar`,
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
      });
    });

    it('registra só o retorno do Claude e não grava nada', async () => {
      const register = (body: string) =>
        raw('/api/connector/oauth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
        });
      const accepted = await register(JSON.stringify({ redirect_uris: [CALLBACK] }));
      expect(accepted.status).toBe(201);
      expect(await accepted.json()).toMatchObject({ client_id: 'claude' });
      for (const uri of [
        'https://evil.example/cb',
        `${CALLBACK}/x`,
        `${CALLBACK}?a=1`,
        'https://claude.ai.evil.example/api/mcp/auth_callback',
        'http://localhost/callback',
      ]) {
        const response = await register(JSON.stringify({ redirect_uris: [CALLBACK, uri] }));
        expect(response.status, uri).toBe(400);
      }
      expect((await register('não é json')).status).toBe(400);
      expect(await count('connector_grants')).toBe(0);
    });
  });

  describe('autorização', () => {
    it('exige sessão, passkey recente e um pedido reconhecido', async () => {
      const denied: Array<[object, number]> = [
        [{ redirect_uri: 'https://evil.example/cb' }, 400],
        [{ client_id: 'outro' }, 400],
        [{ code_challenge_method: 'plain' }, 400],
        [{ response_type: 'token' }, 400],
        [{ resource: 'https://outro.example/mcp' }, 400],
      ];
      for (const [over, status] of denied) {
        expect((await authorization(over)).status, JSON.stringify(over)).toBe(status);
      }
      await run("UPDATE sessions SET last_reauthenticated_at = '2020-01-01T00:00:00.000Z'");
      expect((await authorization()).status).toBe(403);
      client.cookies['__Host-pos_session'] = '';
      expect((await authorization()).status).not.toBe(201);
      expect(await count('connector_grants')).toBe(0);
    });

    it('devolve código, estado e emissor, e só guarda hashes', async () => {
      const response = await authorization();
      const { data } = await bodyOf<{ data: { redirectTo: string } }>(response);
      const target = new URL(data.redirectTo);
      expect(`${target.origin}${target.pathname}`).toBe(CALLBACK);
      expect(target.searchParams.get('state')).toBe('estado-1');
      expect(target.searchParams.get('iss')).toBe(ORIGIN);
      const code = target.searchParams.get('code') ?? '';
      const pair = await bodyOf<Tokens>(await exchange(code));
      expect(pair.expires_in).toBe(3600);
      const stored = await first<{ all: string }>(
        `SELECT group_concat(token_hash) AS "all" FROM connector_tokens`,
      );
      for (const secret of [code, pair.access_token, pair.refresh_token]) {
        expect(stored.all).not.toContain(secret);
        expect(stored.all).toContain(await sha256Hex(secret));
      }
    });
  });

  describe('troca e renovação de tokens', () => {
    it('recusa verificador, retorno, recurso, cliente e formato errados', async () => {
      expect((await exchange(await newCode(), { code_verifier: 'x'.repeat(64) })).status).toBe(400);
      expect((await exchange(await newCode(), { redirect_uri: 'https://x.example' })).status).toBe(
        400,
      );
      const other = await exchange(await newCode(), { resource: 'https://x.example' });
      expect(await other.json()).toEqual({ error: 'invalid_target' });
      const stranger = await exchange(await newCode(), { client_id: 'outro' });
      expect(await stranger.json()).toEqual({ error: 'invalid_client' });
      const grant = await tokenRequest({ grant_type: 'password' });
      expect(await grant.json()).toEqual({ error: 'unsupported_grant_type' });
      const missing = await tokenRequest({ grant_type: 'refresh_token' });
      expect(await missing.json()).toEqual({ error: 'invalid_request' });
      const json = await raw('/api/connector/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      expect(json.status).toBe(400);
      expect(await count("connector_tokens WHERE kind <> 'code'")).toBe(0);
    });

    it('código vale uma vez; reuso revoga a autorização', async () => {
      const code = await newCode();
      const pair = await bodyOf<Tokens>(await exchange(code));
      expect((await call(pair.access_token, 'consultar_dia')).ok).toBe(true);
      expect(await (await exchange(code)).json()).toEqual({ error: 'invalid_grant' });
      expect((await rpc(pair.access_token, {})).status).toBe(401);
      expect((await refresh(pair.refresh_token)).status).toBe(400);
    });

    it('código e tokens vencidos não valem', async () => {
      const code = await newCode();
      await run("UPDATE connector_tokens SET expires_at = '2020-01-01T00:00:00.000Z'");
      expect((await exchange(code)).status).toBe(400);
      const pair = await connect();
      await run("UPDATE connector_tokens SET expires_at = '2020-01-01T00:00:00.000Z'");
      expect((await rpc(pair.access_token, {})).status).toBe(401);
      expect((await refresh(pair.refresh_token)).status).toBe(400);
    });

    it('renovação troca o par; corrida é tolerada e reuso tardio revoga', async () => {
      const one = await connect();
      const two = await bodyOf<Tokens>(await refresh(one.refresh_token));
      expect(two.refresh_token).not.toBe(one.refresh_token);
      // Repetição imediata falha, mas não derruba a conexão.
      expect((await refresh(one.refresh_token)).status).toBe(400);
      expect((await call(two.access_token, 'consultar_dia')).ok).toBe(true);
      await run(
        "UPDATE connector_tokens SET used_at = '2020-01-01T00:00:00.000Z' WHERE used_at IS NOT NULL",
      );
      expect((await refresh(one.refresh_token)).status).toBe(400);
      expect((await rpc(two.access_token, {})).status).toBe(401);
    });

    it('duas renovações simultâneas: só uma vence', async () => {
      const pair = await connect();
      const results = await Promise.all([refresh(pair.refresh_token), refresh(pair.refresh_token)]);
      expect(results.map((item) => item.status).sort()).toEqual([200, 400]);
    });
  });

  describe('revogação', () => {
    async function status(): Promise<ConnectorStatusDto> {
      return (await bodyOf<{ data: ConnectorStatusDto }>(await client.request('/connector'))).data;
    }

    it('lista, revoga pelo app e corta o acesso na hora', async () => {
      const pair = await connect();
      await call(pair.access_token, 'consultar_dia');
      const before = await status();
      expect(before).toMatchObject({ enabled: true, url: RESOURCE });
      expect(before.grants).toHaveLength(1);
      expect(before.grants[0]).toMatchObject({ clientName: 'Claude', canWrite: true });
      expect(before.grants[0]?.lastUsedAt).not.toBeNull();
      const path = `/connector/grants/${before.grants[0]?.id}`;
      expect((await client.request(path, { method: 'DELETE', json: {} })).status).toBe(200);
      expect((await client.request(path, { method: 'DELETE', json: {} })).status).toBe(404);
      expect((await status()).grants).toEqual([]);
      expect((await rpc(pair.access_token, {})).status).toBe(401);
      expect((await refresh(pair.refresh_token)).status).toBe(400);
    });

    it('sair de todos os dispositivos também encerra o conector', async () => {
      const pair = await connect();
      const response = await client.request('/auth/logout-all', { method: 'POST', json: {} });
      expect(response.ok).toBe(true);
      expect((await rpc(pair.access_token, {})).status).toBe(401);
    });
  });

  describe('protocolo', () => {
    it('sem token, responde 401 com o caminho dos metadados e não grava', async () => {
      const writes = await count('rate_limits');
      for (const authorization of ['', `Bearer ${'a'.repeat(43)}`]) {
        const headers = { Authorization: authorization };
        const response = await raw('/api/connector/mcp', { method: 'POST', headers, body: '{}' });
        expect(response.status).toBe(401);
        expect(response.headers.get('WWW-Authenticate')).toContain(
          `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/connector/mcp"`,
        );
      }
      expect(await count('rate_limits')).toBe(writes);
    });

    it('cookie de sessão não autentica o conector, nem o token autentica o app', async () => {
      const cookie = Object.entries(client.cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
      const response = await raw('/api/connector/mcp', {
        method: 'POST',
        headers: { Cookie: cookie },
        body: '{}',
      });
      expect(response.status).toBe(401);
      const pair = await connect();
      const me = await raw('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${pair.access_token}` },
      });
      expect(me.status).toBe(401);
    });

    it('negocia versão, lista ferramentas e trata mensagens inválidas', async () => {
      const { access_token: token } = await connect();
      const init = await rpc(token, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {} },
      });
      expect(await init.json()).toMatchObject({
        id: 1,
        result: { protocolVersion: '2025-06-18', serverInfo: { name: 'aegis' } },
      });
      const unknown = await rpc(token, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '1999-01-01' },
      });
      expect(await unknown.json()).toMatchObject({ result: { protocolVersion: '2025-11-25' } });
      const note = await rpc(token, { jsonrpc: '2.0', method: 'notifications/initialized' });
      expect(note.status).toBe(202);
      expect(await note.text()).toBe('');
      const ping = await rpc(token, { jsonrpc: '2.0', id: 'a', method: 'ping' });
      expect(await ping.json()).toEqual({ jsonrpc: '2.0', id: 'a', result: {} });

      const list = await bodyOf<{
        result: { tools: Array<{ name: string; inputSchema: { type: string } }> };
      }>(await rpc(token, { jsonrpc: '2.0', id: 2, method: 'tools/list' }));
      expect(list.result.tools).toHaveLength(15);
      expect(list.result.tools.every((tool) => tool.inputSchema.type === 'object')).toBe(true);
      const names = list.result.tools.map((tool) => tool.name).join(' ');
      expect(names).not.toMatch(/apagar|excluir|financ|saude|export/);

      expect((await rpc(token, '{')).status).toBe(400);
      expect((await rpc(token, [])).status).toBe(400);
      const method = await rpc(token, { jsonrpc: '2.0', id: 3, method: 'resources/list' });
      expect(await method.json()).toMatchObject({ error: { code: -32601 } });
      const tool = { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'x' } };
      expect(await (await rpc(token, tool)).json()).toMatchObject({ error: { code: -32602 } });
      expect((await rpc(token, {}, { Origin: 'https://evil.example' })).status).toBe(403);
      expect((await rpc(token, {}, { 'MCP-Protocol-Version': '1999-01-01' })).status).toBe(400);
      expect((await raw('/api/connector/mcp')).status).toBe(405);
      expect((await rpc(token, 'x'.repeat(17_000))).status).toBe(413);
    });

    it('limita as chamadas por autorização', async () => {
      const { access_token: token } = await connect();
      await call(token, 'listar_opcoes');
      await run("UPDATE rate_limits SET count = 60 WHERE key LIKE 'connector:call:%'");
      const response = await rpc(token, { jsonrpc: '2.0', id: 1, method: 'ping' });
      expect(response.status).toBe(429);
      expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0);
    });
  });

  describe('ferramentas', () => {
    let token: string;
    beforeEach(async () => {
      token = (await connect()).access_token;
    });

    it('só consulta: ferramentas de escrita não existem para a autorização', async () => {
      const reader = (await connect({ allowWrite: false })).access_token;
      const list = await bodyOf<{ result: { tools: unknown[] } }>(
        await rpc(reader, { jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      );
      expect(list.result.tools).toHaveLength(3);
      const response = await rpc(reader, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'criar_tarefa', arguments: { titulo: 'X' } },
      });
      expect(await response.json()).toMatchObject({ error: { code: -32602 } });
      expect(await count('tasks')).toBe(0);
    });

    it('responde hábitos por nome, sem acento, e audita a origem', async () => {
      await create('/habits', { name: 'Inglês', weight: 2 });
      const done = await call(token, 'responder_habito', { habito: 'ingles', situacao: 'feito' });
      expect(done.data).toMatchObject({ gravado: true });
      const again = await call(token, 'responder_habito', { habito: 'Inglês', situacao: 'feito' });
      expect(again.data).toMatchObject({ gravado: false });
      // Ir e voltar no mesmo dia são operações distintas.
      for (const situacao of ['falta', 'feito', 'limpar', 'feito']) {
        const reply = await call(token, 'responder_habito', { habito: 'Inglês', situacao });
        expect(reply.data, situacao).toMatchObject({ gravado: true });
      }
      const day = await call(token, 'consultar_dia');
      expect(day.data).toMatchObject({ hoje: today, habitos: [{ situacao: 'done' }] });
      expect(await count("audit_log WHERE request_id LIKE 'mcp_%'")).toBeGreaterThan(0);

      const wrong = await call(token, 'responder_habito', { habito: 'Yoga', situacao: 'feito' });
      expect(wrong).toMatchObject({ ok: false });
      expect(wrong.text).toContain('Inglês');
      const future = await call(token, 'responder_habito', {
        habito: 'Inglês',
        situacao: 'feito',
        dia: addLocalDays(today, 1),
      });
      expect(future.ok).toBe(false);
    });

    it('registra estudo uma vez; repetir exige confirmação explícita', async () => {
      const course = await create('/studies/courses', { title: 'Cálculo' });
      const args = { assunto: 'Limites', minutos: 40, materia: 'calculo' };
      expect((await call(token, 'registrar_estudo', args)).data).toMatchObject({ gravado: true });
      expect((await call(token, 'registrar_estudo', args)).data).toMatchObject({ gravado: false });
      expect(await count(`study_sessions WHERE course_id = '${course}'`)).toBe(1);
      const second = await call(token, 'registrar_estudo', { ...args, repeticao: 2 });
      expect(second.data).toMatchObject({ gravado: true });
      const yesterday = addLocalDays(today, -1);
      await call(token, 'registrar_estudo', { ...args, dia: yesterday });
      expect(await count(`study_sessions WHERE local_date = '${yesterday}'`)).toBe(1);
      expect((await call(token, 'registrar_estudo', { ...args, materia: 'X' })).ok).toBe(false);
      expect((await call(token, 'registrar_estudo', { ...args, minutos: 0 })).ok).toBe(false);
      expect((await call(token, 'registrar_estudo', { ...args, dia: '2026-02-30' })).ok).toBe(
        false,
      );
    });

    it('registra treino, leitura, conclusão de livro, tarefa e resultado', async () => {
      await create('/habits', { name: 'Treino' });
      const workout = await call(token, 'registrar_treino', { atividade: 'Lower', minutos: 60 });
      expect(workout.data).toMatchObject({ gravado: true });

      await create('/life/reading/materials', { title: 'Livro A', status: 'reading' });
      const options = await call(token, 'listar_opcoes');
      expect(options.data).toMatchObject({ livros: [{ titulo: 'Livro A' }] });
      expect((await call(token, 'registrar_leitura', { livro: 'Livro A' })).ok).toBe(false);
      const pages = await call(token, 'registrar_leitura', { livro: 'livro a', paginas: 20 });
      expect(pages.data).toMatchObject({ gravado: true });
      const end = await call(token, 'registrar_leitura', { livro: 'Livro A', terminou: true });
      expect(end.data).toMatchObject({ gravado: true });
      const month = await call(token, 'consultar_mes');
      expect(month.data).toMatchObject({ livros: { concluidos: 1 } });
      expect((await call(token, 'listar_opcoes')).data).toMatchObject({
        livros: [{ titulo: 'Livro A', situacao: 'finished', concluido: true }],
      });

      const task = await call(token, 'criar_tarefa', { titulo: 'Prova', prazo: today });
      expect(task.data).toMatchObject({ gravado: true });
      expect((await call(token, 'consultar_dia')).data).toMatchObject({
        tarefas: [{ titulo: 'Prova', prazo: today }],
      });

      const proof = await call(token, 'registrar_resultado', {
        habito: 'Treino',
        texto: 'Agachamento 80 kg',
      });
      expect(proof.data).toMatchObject({ gravado: true });
      expect((await call(token, 'consultar_mes')).data).toMatchObject({
        provas: [{ texto: 'Agachamento 80 kg' }],
      });
    });

    it('recusa argumento desconhecido e não vaza finanças nem saúde', async () => {
      const extra = await call(token, 'consultar_dia', { sql: 'DROP TABLE users' });
      expect(extra.ok).toBe(false);
      const all = await Promise.all(
        ['consultar_dia', 'consultar_mes', 'listar_opcoes'].map((name) => call(token, name)),
      );
      expect(all.map((item) => item.text).join()).not.toMatch(/amount|financ|health|sono|peso_kg/i);
    });
    describe('cadastros', () => {
      const sum = async (sqlText: string) => (await first<{ n: number | null }>(sqlText)).n ?? 0;
      const failsWith = async (name: string, args: object, pattern: RegExp) => {
        const reply = await call(token, name, args);
        expect(reply.ok, `${name} ${JSON.stringify(args)}`).toBe(false);
        expect(reply.text).toMatch(pattern);
      };

      it('toda ferramenta de escrita pede confirmação e nenhuma exclui', async () => {
        const list = await bodyOf<{
          result: { tools: Array<{ name: string; description: string; annotations: object }> };
        }>(await rpc(token, { jsonrpc: '2.0', id: 1, method: 'tools/list' }));
        const writers = list.result.tools.filter(
          (tool) => !['consultar_dia', 'consultar_mes', 'listar_opcoes'].includes(tool.name),
        );
        expect(writers).toHaveLength(12);
        for (const tool of writers) {
          expect(tool.description, tool.name).toContain('Confirme com a pessoa antes de gravar.');
          expect(tool.annotations, tool.name).toMatchObject({ destructiveHint: false });
        }
        const init = await bodyOf<{ result: { instructions: string } }>(
          await rpc(token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        );
        expect(init.result.instructions).toMatch(/criar_materia, adicionar_livro, criar_habito/);
      });

      it('criar_materia: cria, liga o hábito e o estudo passa a marcá-lo', async () => {
        await create('/habits', { name: 'Inglês', weight: 2 });
        const made = await call(token, 'criar_materia', {
          nome: 'Inglês B2',
          habito_vinculado: 'ingles',
        });
        expect(made.data).toMatchObject({ gravado: true });
        expect(made.data['resumo']).toMatch(/Inglês B2.*20 min/);
        const course = await first<{ id: string; status: string }>(
          "SELECT id, status FROM courses WHERE title = 'Inglês B2'",
        );
        expect(course.status).toBe('active');
        expect(
          await first("SELECT auto_kind, auto_ref, auto_minutes FROM habits WHERE name = 'Inglês'"),
        ).toEqual({ auto_kind: 'study', auto_ref: course.id, auto_minutes: 20 });
        expect((await call(token, 'listar_opcoes')).data).toMatchObject({
          materias: ['Inglês B2'],
          materiasArquivadas: [],
        });
        const study = await call(token, 'registrar_estudo', {
          assunto: 'Conversação',
          minutos: 25,
          materia: 'ingles b2',
        });
        expect(study.data).toMatchObject({ gravado: true });
        expect((await call(token, 'consultar_dia')).data).toMatchObject({
          habitos: [{ nome: 'Inglês', situacao: 'done', automatico: true }],
        });
        const audit = await first<{ n: number }>(
          "SELECT count(*) AS n FROM audit_log WHERE entity_type = 'course' AND request_id LIKE 'mcp_%'",
        );
        expect(audit.n).toBe(1);
      });

      it('criar_materia: se o vínculo falhar, a matéria não é gravada (lote único)', async () => {
        await create('/habits', { name: 'Inglês' });
        const before = await count('audit_log');
        const operations = await count('operation_results');
        // Falha simulada só na gravação do vínculo: a matéria vem antes no mesmo lote.
        await run(
          "CREATE TRIGGER falha_vinculo BEFORE UPDATE OF auto_ref ON habits BEGIN SELECT RAISE(ABORT, 'falha simulada'); END",
        );
        const response = await rpc(token, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'criar_materia',
            arguments: { nome: 'Inglês B2', habito_vinculado: 'Inglês' },
          },
        });
        // RAISE(ABORT) é SQLITE_CONSTRAINT: o tratador geral responde 409, sem gravar nada.
        expect(response.status).toBe(409);
        expect(await count('courses')).toBe(0);
        expect(await count('audit_log')).toBe(before);
        expect(await count('operation_results')).toBe(operations);
        expect(await first("SELECT auto_ref, version FROM habits WHERE name = 'Inglês'")).toEqual({
          auto_ref: null,
          version: 1,
        });
        await run('DROP TRIGGER falha_vinculo');
        const retry = await call(token, 'criar_materia', {
          nome: 'Inglês B2',
          habito_vinculado: 'Inglês',
        });
        expect(retry.data).toMatchObject({ gravado: true });
        expect(await count('courses')).toBe(1);
      });

      it('editar_materia: renomear e vincular caem juntos quando o vínculo falha', async () => {
        await create('/habits', { name: 'Estudo' });
        await call(token, 'criar_materia', { nome: 'Redes' });
        await run(
          "CREATE TRIGGER falha_vinculo BEFORE UPDATE OF auto_ref ON habits BEGIN SELECT RAISE(ABORT, 'falha simulada'); END",
        );
        const response = await rpc(token, {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'editar_materia',
            arguments: { nome_atual: 'Redes', novo_nome: 'Redes II', habito_vinculado: 'Estudo' },
          },
        });
        // RAISE(ABORT) é SQLITE_CONSTRAINT: o tratador geral responde 409, sem gravar nada.
        expect(response.status).toBe(409);
        expect(await first('SELECT title, version FROM courses')).toEqual({
          title: 'Redes',
          version: 1,
        });
        await run('DROP TRIGGER falha_vinculo');
      });

      it('criar_materia: recusa duplicata, limites e hábito inexistente sem gravar', async () => {
        expect((await call(token, 'criar_materia', { nome: 'Cálculo' })).ok).toBe(true);
        await failsWith('criar_materia', { nome: ' calculo ' }, /Já existe uma matéria/);
        await failsWith('criar_materia', { nome: '' }, /Argumentos inválidos/);
        await failsWith('criar_materia', { nome: 'x'.repeat(61) }, /Argumentos inválidos/);
        await failsWith('criar_materia', { nome: 'Física', minutos_minimos: 30 }, /só vale com/);
        await failsWith(
          'criar_materia',
          { nome: 'Física', habito_vinculado: 'Nenhum' },
          /Hábito "Nenhum" não encontrado/,
        );
        await failsWith(
          'criar_materia',
          { nome: 'Física', habito_vinculado: 'x', minutos_minimos: 0 },
          /Argumentos inválidos/,
        );
        expect(await count('courses')).toBe(1);
      });

      it('editar_materia: renomeia, liga, arquiva sem perder sessões e reativa', async () => {
        await create('/habits', { name: 'Estudo' });
        await call(token, 'criar_materia', { nome: 'Algoritmos' });
        await call(token, 'criar_materia', { nome: 'Redes' });
        await call(token, 'registrar_estudo', {
          assunto: 'Grafos',
          minutos: 40,
          materia: 'Algoritmos',
        });
        await failsWith(
          'editar_materia',
          { nome_atual: 'Algoritmos', novo_nome: 'REDES' },
          /Já existe uma matéria com esse nome: "Redes"/,
        );
        await failsWith('editar_materia', { nome_atual: 'Algoritmos' }, /Nada para alterar/);
        await failsWith(
          'editar_materia',
          { nome_atual: 'Algoritmos', novo_nome: 'x'.repeat(61) },
          /Argumentos inválidos/,
        );
        await failsWith(
          'editar_materia',
          { nome_atual: 'Química', arquivar: true },
          /não encontrad/,
        );

        const renamed = await call(token, 'editar_materia', {
          nome_atual: 'algoritmos',
          novo_nome: 'Algoritmos II',
          habito_vinculado: 'Estudo',
          minutos_minimos: 30,
        });
        expect(renamed.data).toMatchObject({ gravado: true });
        const course = await first<{ id: string; version: number }>(
          "SELECT id, version FROM courses WHERE title = 'Algoritmos II'",
        );
        expect(course.version).toBe(2);
        expect(
          await first("SELECT auto_ref, auto_minutes FROM habits WHERE name = 'Estudo'"),
        ).toEqual({ auto_ref: course.id, auto_minutes: 30 });

        const archived = await call(token, 'editar_materia', {
          nome_atual: 'Algoritmos II',
          arquivar: true,
        });
        expect(archived.data).toMatchObject({ gravado: true });
        expect((await call(token, 'listar_opcoes')).data).toMatchObject({
          materias: ['Redes'],
          materiasArquivadas: ['Algoritmos II'],
        });
        expect(await first('SELECT status FROM courses WHERE id = ?', course.id)).toEqual({
          status: 'dropped',
        });
        expect(await count(`study_sessions WHERE course_id = '${course.id}'`)).toBe(1);
        const same = await call(token, 'editar_materia', {
          nome_atual: 'Algoritmos II',
          arquivar: true,
        });
        expect(same.data).toMatchObject({ gravado: false });

        const back = await call(token, 'editar_materia', {
          nome_atual: 'Algoritmos II',
          arquivar: false,
        });
        expect(back.data).toMatchObject({ gravado: true });
        expect(await first('SELECT status FROM courses WHERE id = ?', course.id)).toEqual({
          status: 'active',
        });
      });

      it('adicionar_livro: página atual guarda a posição sem criar sessão nem contar no ritmo', async () => {
        const made = await call(token, 'adicionar_livro', {
          titulo: 'Memórias Póstumas',
          autor: 'Machado de Assis',
          total_paginas: 200,
          pagina_atual: 40,
        });
        expect(made.data).toMatchObject({ gravado: true });
        expect(await count('reading_sessions')).toBe(0);
        expect(
          await first(
            "SELECT reading_status, pages_before FROM reading_materials WHERE status = 'active'",
          ),
        ).toEqual({ reading_status: 'reading', pages_before: 40 });
        expect((await call(token, 'listar_opcoes')).data).toMatchObject({
          livros: [{ titulo: 'Memórias Póstumas', situacao: 'reading', concluido: false }],
        });
        // Ritmo e meta semanal vêm só das sessões: as 40 páginas de antes não aparecem.
        const summary = await bodyOf<{ data: { pagesRead: number; minutes: number } }>(
          await client.request(`/life/reading/summary?from=${today}&to=${today}`),
        );
        expect(summary.data).toMatchObject({ pagesRead: 0, minutes: 0 });

        const plain = await call(token, 'adicionar_livro', { titulo: 'Dom Casmurro' });
        expect(plain.data).toMatchObject({ gravado: true });
        expect(
          await first(
            "SELECT reading_status, pages_before FROM reading_materials WHERE title = 'Dom Casmurro'",
          ),
        ).toEqual({ reading_status: 'planned', pages_before: 0 });

        await failsWith('adicionar_livro', { titulo: 'MEMORIAS POSTUMAS' }, /Já existe um livro/);
        await failsWith(
          'adicionar_livro',
          { titulo: 'Novo', total_paginas: 100, pagina_atual: 101 },
          /não pode passar de total_paginas/,
        );
        await failsWith('adicionar_livro', { titulo: 'Novo', total_paginas: 0 }, /inválidos/);
        await failsWith('adicionar_livro', { titulo: 'Novo', pagina_atual: -1 }, /inválidos/);
        await failsWith('adicionar_livro', { titulo: 'Novo', pagina_atual: 20_001 }, /inválidos/);
        await failsWith('adicionar_livro', { titulo: 'x'.repeat(301) }, /inválidos/);
        expect(await count('reading_materials')).toBe(2);
        expect(await count('reading_sessions')).toBe(0);
      });

      it('editar_livro: avanço só de posição, por padrão, não cria sessão', async () => {
        await call(token, 'adicionar_livro', {
          titulo: 'Livro P',
          total_paginas: 300,
          pagina_atual: 50,
        });
        const moved = await call(token, 'editar_livro', {
          titulo_atual: 'livro p',
          pagina_atual: 120,
        });
        expect(moved.data).toMatchObject({ gravado: true });
        expect(moved.data['resumo']).toMatch(/página 120 \(só a posição\)/);
        expect(await count('reading_sessions')).toBe(0);
        expect(
          await first("SELECT pages_before FROM reading_materials WHERE status = 'active'"),
        ).toEqual({ pages_before: 120 });
        await failsWith(
          'editar_livro',
          { titulo_atual: 'Livro P', contar_como_leitura: true },
          /só vale com pagina_atual/,
        );
        await failsWith(
          'editar_livro',
          { titulo_atual: 'Livro P', pagina_atual: 100 },
          /só avança/,
        );
      });

      it('editar_livro: contar_como_leitura cria a sessão de hoje com a diferença', async () => {
        await call(token, 'adicionar_livro', {
          titulo: 'Livro L',
          total_paginas: 300,
          pagina_atual: 50,
        });
        const read = await call(token, 'editar_livro', {
          titulo_atual: 'Livro L',
          pagina_atual: 80,
          contar_como_leitura: true,
        });
        expect(read.data).toMatchObject({ gravado: true });
        expect(read.data['resumo']).toMatch(/página 80 \(leitura de hoje\)/);
        expect(await first('SELECT pages_read, date FROM reading_sessions')).toEqual({
          pages_read: 30,
          date: today,
        });
        expect(
          await first("SELECT pages_before FROM reading_materials WHERE status = 'active'"),
        ).toEqual({ pages_before: 50 });
        const summary = await bodyOf<{ data: { pagesRead: number } }>(
          await client.request(`/life/reading/summary?from=${today}&to=${today}`),
        );
        expect(summary.data.pagesRead).toBe(30);
        // A posição soma as páginas de antes e as sessões: 50 + 30.
        await failsWith('editar_livro', { titulo_atual: 'Livro L', pagina_atual: 79 }, /página 80/);
      });

      it('editar_livro: conclui sem leitura, reabre, recusa duplicata e preserva páginas', async () => {
        await call(token, 'adicionar_livro', { titulo: 'Livro B', total_paginas: 300 });
        await call(token, 'adicionar_livro', { titulo: 'Livro C' });
        await call(token, 'editar_livro', {
          titulo_atual: 'Livro B',
          pagina_atual: 120,
          contar_como_leitura: true,
        });
        await failsWith(
          'editar_livro',
          { titulo_atual: 'Livro B', pagina_atual: 301 },
          /não pode passar de total_paginas/,
        );
        await failsWith(
          'editar_livro',
          { titulo_atual: 'Livro B', novo_titulo: 'livro c' },
          /Já existe um livro/,
        );
        const nothing = await call(token, 'editar_livro', {
          titulo_atual: 'Livro B',
          pagina_atual: 120,
        });
        expect(nothing.data).toMatchObject({ gravado: false });

        const done = await call(token, 'editar_livro', {
          titulo_atual: 'Livro B',
          novo_titulo: 'Livro B (2ª ed.)',
          concluido: true,
        });
        expect(done.data).toMatchObject({ gravado: true });
        const active = await first<{ id: string; finished_on: string; reading_status: string }>(
          "SELECT id, finished_on, reading_status FROM reading_materials WHERE status = 'active' AND title LIKE 'Livro B%'",
        );
        expect(active).toMatchObject({ finished_on: today, reading_status: 'finished' });
        // A correção cria um id novo; as páginas seguem com ele e a versão antiga fica no histórico.
        expect(
          await sum(
            `SELECT sum(pages_read) AS n FROM reading_sessions WHERE status = 'active' AND material_id = '${active.id}'`,
          ),
        ).toBe(120);
        // Duas correções: a página passou o livro para "lendo" e depois ele foi concluído.
        expect(await count("reading_materials WHERE status = 'superseded'")).toBe(2);
        expect((await call(token, 'listar_opcoes')).data).toMatchObject({
          livros: expect.arrayContaining([
            { titulo: 'Livro B (2ª ed.)', situacao: 'finished', concluido: true },
          ]),
        });
        await failsWith(
          'registrar_leitura',
          { livro: 'Livro B (2ª ed.)', paginas: 5 },
          /não encontrado/,
        );

        const reopened = await call(token, 'editar_livro', {
          titulo_atual: 'Livro B (2ª ed.)',
          concluido: false,
        });
        expect(reopened.data).toMatchObject({ gravado: true });
        expect(
          await first(
            "SELECT reading_status, finished_on FROM reading_materials WHERE status = 'active' AND title LIKE 'Livro B%'",
          ),
        ).toEqual({ reading_status: 'reading', finished_on: null });
        await failsWith('editar_livro', { titulo_atual: 'Livro C', autor: '' }, /inválidos/);
        await failsWith('editar_livro', { titulo_atual: 'Livro C', total_paginas: 0 }, /inválidos/);
      });

      it('criar_habito: peso, folgas, duplicata sem acento e limites', async () => {
        const made = await call(token, 'criar_habito', {
          nome: 'Meditação',
          minimo: '10 minutos',
          peso: 3,
          dias_de_folga: ['domingo', 'sabado'],
        });
        expect(made.data).toMatchObject({ gravado: true });
        expect(
          await first(
            'SELECT h.minimum, r.weight, r.rest_mask FROM habits h JOIN habit_rules r ON r.habit_id = h.id',
          ),
        ).toEqual({ minimum: '10 minutos', weight: 3, rest_mask: 0b1000001 });

        await failsWith('criar_habito', { nome: 'meditacao', minimo: '' }, /Já existe um hábito/);
        await failsWith('criar_habito', { nome: 'X', minimo: '', peso: 6 }, /inválidos/);
        await failsWith('criar_habito', { nome: 'x'.repeat(61), minimo: '' }, /inválidos/);
        await failsWith('criar_habito', { nome: 'X', minimo: 'y'.repeat(121) }, /inválidos/);
        await failsWith(
          'criar_habito',
          { nome: 'X', minimo: '', dias_de_folga: ['segunda', 'segunda'] },
          /repetidos/,
        );
        await failsWith(
          'criar_habito',
          {
            nome: 'X',
            minimo: '',
            dias_de_folga: ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'],
          },
          /inválidos/,
        );
        await failsWith(
          'criar_habito',
          { nome: 'X', minimo: '', dias_de_folga: ['terça'] },
          /inválidos/,
        );
        for (let index = 2; index <= 8; index += 1) {
          expect((await call(token, 'criar_habito', { nome: `H${index}`, minimo: '' })).ok).toBe(
            true,
          );
        }
        await failsWith('criar_habito', { nome: 'H9', minimo: '' }, /no máximo 8/);
        expect(await count('habits')).toBe(8);
      });

      it('editar_habito: renomeia, muda regras, arquiva e preserva o histórico', async () => {
        await call(token, 'criar_habito', { nome: 'Leitura', minimo: '10 páginas' });
        await call(token, 'criar_habito', { nome: 'Corrida', minimo: '20 min' });
        await call(token, 'responder_habito', { habito: 'Leitura', situacao: 'feito' });

        await failsWith('editar_habito', { nome_atual: 'Leitura' }, /Nada para alterar/);
        await failsWith(
          'editar_habito',
          { nome_atual: 'Leitura', novo_nome: 'CORRIDA' },
          /Já existe um hábito/,
        );
        await failsWith('editar_habito', { nome_atual: 'Leitura', peso: 0 }, /inválidos/);
        await failsWith('editar_habito', { nome_atual: 'Leitura', arquivar: false }, /inválidos/);

        const edited = await call(token, 'editar_habito', {
          nome_atual: 'leitura',
          novo_nome: 'Leitura diária',
          minimo: '15 páginas',
          peso: 2,
          dias_de_folga: ['domingo'],
        });
        expect(edited.data).toMatchObject({ gravado: true });
        expect(
          await first(
            "SELECT h.minimum, r.weight, r.rest_mask FROM habits h JOIN habit_rules r ON r.habit_id = h.id WHERE h.name = 'Leitura diária'",
          ),
        ).toEqual({ minimum: '15 páginas', weight: 2, rest_mask: 1 });

        const archived = await call(token, 'editar_habito', {
          nome_atual: 'Leitura diária',
          arquivar: true,
        });
        expect(archived.data).toMatchObject({ gravado: true });
        expect(await first("SELECT end_date FROM habits WHERE name = 'Leitura diária'")).toEqual({
          end_date: today,
        });
        expect(await count('habit_logs')).toBe(1);
        expect(await count('habits')).toBe(2);
        await failsWith(
          'editar_habito',
          { nome_atual: 'Leitura diária', peso: 3 },
          /não encontrado/,
        );
      });
    });
  });
});
