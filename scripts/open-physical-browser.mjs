#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENV_DIR } from './lib/physical-env-dir.mjs';

/**
 * Abre a URL local da validação física num perfil dedicado do Edge/Chromium.
 * O certificado é confiável pelo NSS do usuário (ver trust-local-ca.mjs), sem
 * flags que desabilitem validação TLS e sem usar o perfil pessoal do navegador.
 */

function readEnvironment() {
  const path = join(ENV_DIR, 'environment.json');
  if (!existsSync(path)) {
    throw new Error(
      'Ambiente físico não preparado. Execute: node scripts/prepare-physical-env.mjs',
    );
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function findBrowser() {
  for (const candidate of [
    'microsoft-edge',
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
  ]) {
    for (const dir of (process.env.PATH ?? '').split(':')) {
      const fullPath = join(dir, candidate);
      if (existsSync(fullPath)) return fullPath;
    }
  }
  return null;
}

const env = readEnvironment();
const browser = findBrowser();
if (browser === null) {
  console.log(`Nenhum navegador Chromium/Edge encontrado no PATH. Abra manualmente: ${env.appUrl}`);
  process.exit(0);
}
mkdirSync(env.browserProfileDir, { recursive: true });
const child = spawn(
  browser,
  [
    `--user-data-dir=${env.browserProfileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    env.appUrl,
  ],
  { detached: true, stdio: 'ignore' },
);
child.unref();
console.log(`Navegador aberto em perfil dedicado: ${browser}`);
console.log(`URL: ${env.appUrl}`);
