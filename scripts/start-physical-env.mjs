#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { ENV_DIR } from './lib/physical-env-dir.mjs';

/**
 * Inicia/para o Worker + D1 isolados da validação física e o portal HTTP que
 * entrega apenas o certificado CA local (sem dados da aplicação) ao celular.
 * Nenhum recurso remoto é tocado.
 */
const ROOT = resolve(import.meta.dirname, '..');
const WRANGLER = resolve(ROOT, 'node_modules/wrangler/bin/wrangler.js');
const PORTAL_MODE = process.argv.includes('--portal');

function readEnvironment() {
  const path = join(ENV_DIR, 'environment.json');
  if (!existsSync(path)) {
    throw new Error(
      'Ambiente físico não preparado. Execute: node scripts/prepare-physical-env.mjs',
    );
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function isWorkerHealthy(env) {
  return new Promise((resolveHealth) => {
    const request = httpsGet(
      `${env.appUrl}/api/v1/health`,
      { ca: readFileSync(env.caCertPath), timeout: 2000 },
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

function isPortalHealthy(env) {
  return fetch(`${env.portalUrl}/health`, { signal: AbortSignal.timeout(1500) })
    .then((response) => response.ok)
    .catch(() => false);
}

function stopPidFile(file) {
  if (!existsSync(file)) return;
  const pid = Number(readFileSync(file, 'utf8').trim());
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Processo já encerrado ou de outra sessão.
    }
  }
}

async function stopEnvironment(env) {
  stopPidFile(join(ENV_DIR, 'wrangler.pid'));
  stopPidFile(join(ENV_DIR, 'portal.pid'));
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (!(await isWorkerHealthy(env)) && !(await isPortalHealthy(env))) break;
    await sleep(200);
  }
  if (await isWorkerHealthy(env)) {
    throw new Error('Worker local ainda respondeu após tentativa de encerramento.');
  }
}

function runPortal(env) {
  const caPem = readFileSync(env.caCertPath);
  const mobileConfig = readFileSync(env.mobileConfigPath);
  const html = `<!doctype html>
<html lang="pt-BR">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Personal OS — certificado local</title></head>
<body style="font-family:system-ui;padding:24px;line-height:1.5">
<h1>Certificado local de teste</h1>
<p>Este portal entrega apenas o certificado CA local usado na validação física do Personal OS.
Ele não contém dados da aplicação.</p>
<p>Hostname de teste: <strong>${env.hostname}</strong></p>
<ul>
<li><a href="/personal-os-local-ca.mobileconfig">iPhone/iPad — instalar perfil (baixar .mobileconfig)</a></li>
<li><a href="/ca.crt">Android/outros — baixar certificado CA (.crt)</a></li>
</ul>
<p>Depois de instalar, confie explicitamente no certificado nas configurações do aparelho.</p>
</body></html>`;
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
      .pathname;
    if (request.method !== 'GET') {
      response.writeHead(405).end();
      return;
    }
    if (path === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    if (path === '/') {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
      return;
    }
    if (path === '/ca.crt') {
      response.writeHead(200, {
        'Content-Type': 'application/x-x509-ca-cert',
        'Content-Disposition': 'attachment; filename="personal-os-local-ca.crt"',
      });
      response.end(caPem);
      return;
    }
    if (path === '/personal-os-local-ca.mobileconfig') {
      response.writeHead(200, {
        'Content-Type': 'application/x-apple-aspen-config',
        'Content-Disposition': 'attachment; filename="personal-os-local-ca.mobileconfig"',
      });
      response.end(mobileConfig);
      return;
    }
    response.writeHead(404).end();
  });
  server.listen(env.portalPort, '0.0.0.0');
}

function spawnDetached(command, args, logPath, cwd) {
  const out = openSync(logPath, 'a');
  const child = spawn(command, args, {
    cwd,
    detached: true,
    stdio: ['ignore', out, out],
    env: { ...process.env },
  });
  child.unref();
  return child.pid;
}

async function startEnvironment(env) {
  if (!existsSync(env.configPath)) throw new Error('Configuração local ausente; execute prepare.');
  mkdirSync(ENV_DIR, { recursive: true });

  if (!(await isWorkerHealthy(env))) {
    const workerPid = spawnDetached(
      process.execPath,
      [
        WRANGLER,
        'dev',
        '--config',
        env.configPath,
        '--ip',
        '0.0.0.0',
        '--port',
        String(env.port),
        '--local',
        '--local-protocol',
        'https',
        '--https-key-path',
        env.serverKeyPath,
        '--https-cert-path',
        env.serverCertPath,
      ],
      join(ENV_DIR, 'wrangler.log'),
      ENV_DIR,
    );
    writeFileSync(join(ENV_DIR, 'wrangler.pid'), String(workerPid));
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      if (await isWorkerHealthy(env)) break;
      await sleep(500);
    }
    if (!(await isWorkerHealthy(env))) {
      throw new Error(`Worker local não ficou saudável. Veja ${join(ENV_DIR, 'wrangler.log')}.`);
    }
  }

  if (!(await isPortalHealthy(env))) {
    const portalPid = spawnDetached(
      process.execPath,
      [resolve(import.meta.dirname, 'start-physical-env.mjs'), '--portal'],
      join(ENV_DIR, 'portal.log'),
      ENV_DIR,
    );
    writeFileSync(join(ENV_DIR, 'portal.pid'), String(portalPid));
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      if (await isPortalHealthy(env)) break;
      await sleep(200);
    }
    if (!(await isPortalHealthy(env))) {
      throw new Error(
        `Portal de certificado não ficou saudável. Veja ${join(ENV_DIR, 'portal.log')}.`,
      );
    }
  }
}

const env = readEnvironment();
if (PORTAL_MODE) {
  runPortal(env);
} else if (process.argv.includes('--stop')) {
  await stopEnvironment(env);
  console.log('Ambiente físico local encerrado (D1 local preservado).');
} else {
  if (process.argv.includes('--restart')) await stopEnvironment(env);
  await startEnvironment(env);
  console.log(`Worker + D1 local: ${env.appUrl}`);
  console.log(`Portal do certificado: ${env.portalUrl}`);
  console.log(`RP_ID: ${env.rpId} | Origin: ${env.origin}`);
}
