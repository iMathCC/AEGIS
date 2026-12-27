import { execFileSync, spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium, expect, type BrowserContext, type Page } from '@playwright/test';
import { localDatabaseFile, wipeAndSeed } from '../../../../scripts/lib/local-db.mjs';

/**
 * Utilitários compartilhados pelos testes E2E contra o Worker/D1 local isolado.
 * Todos os caminhos são derivados da worktree atual (`process.cwd()`), nunca de
 * outro checkout. Nenhum recurso de produção é tocado.
 */
export const BROWSER_ENV_DIR = resolve(process.cwd(), '.wrangler/e2e/browser-env');
const LOCAL_CERT = join(BROWSER_ENV_DIR, 'localhost.crt');
const BROWSER_CONFIG = join(BROWSER_ENV_DIR, 'wrangler.browser.toml');
const BROWSER_PORT = 8788;
const BASE_URL = process.env['PLAYWRIGHT_BASE_URL'] ?? `https://localhost:${BROWSER_PORT}`;
const BROWSER_BASE_URL = `https://localhost:${BROWSER_PORT}`;
export const SETUP_TOKEN = 'browser-setup-token';

const WRANGLER = resolve(process.cwd(), 'node_modules/wrangler/bin/wrangler.js');
const SEED_SQL = resolve(process.cwd(), 'packages/db/src/seed.sql');
const SERVER_LOG = join(BROWSER_ENV_DIR, 'wrangler-dev.log');

const AUTHENTICATOR_OPTIONS = {
  protocol: 'ctap2',
  transport: 'internal',
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
};

export interface AuthenticatorHarness {
  readonly authenticatorId: string;
  replaceWithNewDevice(): Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

/**
 * `wrangler d1 execute --local` abre o mesmo SQLite que o Worker em execução; sob carga o
 * runner devolve SQLITE_BUSY. É contenção transitória do ambiente de teste, não falha do
 * produto: repete algumas vezes com espera crescente e só então propaga o erro original.
 */
export function execFileSyncRetry(
  file: string,
  args: string[],
  options: Parameters<typeof execFileSync>[2] & { encoding: 'utf8' },
): string {
  const attempts = 6;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return execFileSync(file, args, options) as unknown as string;
    } catch (error) {
      const message =
        String((error as { stderr?: unknown; message?: unknown }).stderr ?? '') +
        String((error as Error).message);
      if (attempt >= attempts || !/SQLITE_BUSY|database is locked/i.test(message)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500 * attempt);
    }
  }
}

export function d1Json<T>(sql: string): T[] {
  const out = execFileSyncRetry(
    process.execPath,
    [
      WRANGLER,
      'd1',
      'execute',
      'DB',
      '--local',
      '--json',
      '--yes',
      '--config',
      BROWSER_CONFIG,
      '--command',
      sql,
    ],
    { cwd: BROWSER_ENV_DIR, encoding: 'utf8' },
  );
  const parsed = JSON.parse(out) as Array<{ results?: T[] }>;
  return parsed[0]?.results ?? [];
}

function isLocalServerHealthy(): Promise<boolean> {
  return new Promise((resolveHealth) => {
    const request = httpsGet(
      `${BROWSER_BASE_URL}/api/v1/health`,
      {
        // Valida o certificado autoassinado local contra ele mesmo (sem desligar a verificação).
        ca: existsSync(LOCAL_CERT) ? readFileSync(LOCAL_CERT) : undefined,
        timeout: 1500,
      },
      (response) => {
        response.resume();
        resolveHealth(response.statusCode === 200);
      },
    );
    request.on('error', () => resolveHealth(false));
    request.on('timeout', () => {
      request.destroy();
      resolveHealth(false);
    });
  });
}

function stopLocalServer(): void {
  let pids: string[];
  try {
    const out = execFileSync('pgrep', ['-f', `wrangler.*--port ${BROWSER_PORT}`], {
      encoding: 'utf8',
    });
    pids = out.trim().split(/\s+/).filter(Boolean);
  } catch {
    return;
  }
  for (const pid of pids) {
    const numeric = Number(pid);
    if (numeric > 0 && numeric !== process.pid) {
      try {
        process.kill(numeric, 'SIGTERM');
      } catch {
        // Processo já encerrado.
      }
    }
  }
}

function wipeAndSeedSqlite(): void {
  const db = new DatabaseSync(localDatabaseFile(BROWSER_ENV_DIR));
  try {
    wipeAndSeed(db, readFileSync(SEED_SQL, 'utf8'));
  } finally {
    db.close();
  }
}

async function startLocalServer(): Promise<void> {
  const out = openSync(SERVER_LOG, 'a');
  const child = spawn(
    process.execPath,
    [
      WRANGLER,
      'dev',
      '--config',
      BROWSER_CONFIG,
      '--port',
      String(BROWSER_PORT),
      '--local',
      '--local-protocol',
      'https',
      '--https-key-path',
      join(BROWSER_ENV_DIR, 'localhost.key'),
      '--https-cert-path',
      join(BROWSER_ENV_DIR, 'localhost.crt'),
    ],
    {
      cwd: BROWSER_ENV_DIR,
      detached: true,
      stdio: ['ignore', out, out],
      env: { ...process.env },
    },
  );
  child.unref();
  writeFileSync(join(BROWSER_ENV_DIR, 'wrangler-dev.pid'), String(child.pid ?? ''));

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await isLocalServerHealthy()) return;
    await sleep(500);
  }
  throw new Error('Servidor Wrangler local não ficou saudável a tempo.');
}

/**
 * Reinicia o servidor local com D1 limpo (schema migrado + seed mínimo).
 * Uso exclusivo do ambiente `.wrangler/e2e/browser-env`; não toca remoto.
 */
export async function resetIsolatedBrowserEnv(): Promise<void> {
  if (!existsSync(BROWSER_CONFIG)) {
    throw new Error(`Ambiente de browser não encontrado. Execute npm run test:e2e:env.`);
  }
  stopLocalServer();
  const stopDeadline = Date.now() + 10_000;
  while (Date.now() < stopDeadline) {
    if (!(await isLocalServerHealthy())) break;
    await sleep(300);
  }
  if (await isLocalServerHealthy()) {
    throw new Error('Servidor local anterior ainda responde na porta de teste.');
  }
  await sleep(300);
  wipeAndSeedSqlite();
  await startLocalServer();
}

export async function enableVirtualAuthenticator(
  context: BrowserContext,
  page: Page,
): Promise<AuthenticatorHarness> {
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const result: unknown = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: AUTHENTICATOR_OPTIONS,
  });
  if (
    typeof result !== 'object' ||
    result === null ||
    !('authenticatorId' in result) ||
    typeof result.authenticatorId !== 'string'
  ) {
    throw new Error('CDP não retornou authenticatorId.');
  }
  const authenticatorId = result.authenticatorId;
  return {
    authenticatorId,
    async replaceWithNewDevice(): Promise<void> {
      await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
      await cdp.send('WebAuthn.addVirtualAuthenticator', { options: AUTHENTICATOR_OPTIONS });
    },
  };
}

export interface SetupOptions {
  readonly displayName?: string;
  readonly timezone?: string;
  readonly passkeyName?: string;
  readonly setupToken?: string;
}

/**
 * Fluxo real de primeiro acesso via UI + WebAuthn virtual CDP no Chromium.
 * A aplicação não possui bypass: a passkey é criada e validada pela API real.
 */
export async function setupAccountThroughUi(
  page: Page,
  options: SetupOptions = {},
): Promise<string[]> {
  const displayName = options.displayName ?? 'Usuário E2E';
  const timezone = options.timezone ?? 'America/Sao_Paulo';
  const passkeyName = options.passkeyName ?? 'Passkey E2E';
  const setupToken = options.setupToken ?? SETUP_TOKEN;

  await page.goto('/');
  await page.getByRole('button', { name: 'Primeiro acesso' }).click();
  await expect(page.getByRole('heading', { name: 'Criar conta' })).toBeVisible();
  await page.getByLabel('Token de setup').fill(setupToken);
  await page.getByLabel('Nome de exibição').fill(displayName);
  await page.getByLabel('Fuso horário').fill(timezone);
  await page.getByLabel('Nome da passkey').fill(passkeyName);
  await page.getByRole('button', { name: 'Criar passkey' }).click();
  await expect(page.getByRole('heading', { name: 'Guarde seus códigos' })).toBeVisible();
  const codes = await page.locator('ol li').allTextContents();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByRole('button', { name: 'Encerrar sessão' })).toBeVisible();
  return codes;
}

/**
 * Conta nova já com a sessão aberta, em qualquer navegador. A passkey virtual só existe no
 * Chromium: nos demais, um Chromium auxiliar faz o cadastro real e a sessão passa pelo cookie.
 */
export async function openNewAccount(
  context: BrowserContext,
  page: Page,
  options: SetupOptions = {},
): Promise<void> {
  if (context.browser()?.browserType().name() === 'chromium') {
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, options);
    return;
  }
  const helper = await chromium.launch({ args: ['--ignore-certificate-errors'] });
  try {
    const helperContext = await helper.newContext({ baseURL: BASE_URL, ignoreHTTPSErrors: true });
    const helperPage = await helperContext.newPage();
    await enableVirtualAuthenticator(helperContext, helperPage);
    await setupAccountThroughUi(helperPage, options);
    await context.addCookies(await helperContext.cookies());
  } finally {
    await helper.close();
  }
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Encerrar sessão' })).toBeVisible();
}

export function localDateFor(timezone: string, instant: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const map = new Map(parts.map((part) => [part.type, part.value]));
  return `${map.get('year')}-${map.get('month')}-${map.get('day')}`;
}
