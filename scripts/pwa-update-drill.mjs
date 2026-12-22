#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENV_DIR } from './lib/physical-env-dir.mjs';

/**
 * Prepara duas versões locais da PWA para validar a atualização sem publicar nada:
 * - v1: build atual da worktree;
 * - v2: build com meta tag de variante no index.html (restaurado ao final).
 * `activate v2` troca a cópia isolada em env/assets; reinicie o Worker local.
 */
const ROOT = resolve(import.meta.dirname, '..');
const WEB_DIR = resolve(ROOT, 'apps/web');
const DIST_DIR = resolve(WEB_DIR, 'dist');
const INDEX_HTML = resolve(WEB_DIR, 'index.html');
const VERSIONS_DIR = join(ENV_DIR, 'versions');
const ASSETS_DIR = join(ENV_DIR, 'assets');
const MARKER = '<meta name="personal-os-build-variant" content="v2" />';

function runBuild() {
  const result = spawnSync('npm', ['run', 'build', '-w', '@personal-os/web'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error('Build web falhou.');
}

function snapshot(name) {
  const target = join(VERSIONS_DIR, name);
  rmSync(target, { recursive: true, force: true });
  cpSync(DIST_DIR, target, { recursive: true });
  return target;
}

function copyToAssets(source) {
  rmSync(ASSETS_DIR, { recursive: true, force: true });
  cpSync(source, ASSETS_DIR, { recursive: true });
}

const [command, variant] = process.argv.slice(2);
if (command === 'prepare') {
  if (!existsSync(ENV_DIR)) {
    throw new Error('Prepare o ambiente físico primeiro: node scripts/prepare-physical-env.mjs');
  }
  const original = readFileSync(INDEX_HTML, 'utf8');
  runBuild();
  snapshot('v1');
  try {
    writeFileSync(INDEX_HTML, original.replace('</head>', `    ${MARKER}\n  </head>`));
    runBuild();
    snapshot('v2');
  } finally {
    writeFileSync(INDEX_HTML, original);
  }
  if (readFileSync(INDEX_HTML, 'utf8') !== original) {
    throw new Error('index.html não foi restaurado após o build v2.');
  }
  console.log('Versões locais preparadas: v1 e v2 (worktree restaurada).');
} else if (command === 'activate') {
  if (variant !== 'v1' && variant !== 'v2') {
    throw new Error('Uso: node scripts/pwa-update-drill.mjs activate <v1|v2>');
  }
  const source = join(VERSIONS_DIR, variant);
  if (!existsSync(source)) {
    throw new Error(`Versão ${variant} não preparada. Execute: pwa-update-drill prepare`);
  }
  copyToAssets(source);
  console.log(`Assets locais ativados: ${variant}.`);
  console.log('Reinicie o Worker local: node scripts/start-physical-env.mjs --restart');
} else {
  throw new Error('Uso: pwa-update-drill.mjs prepare | activate <v1|v2>');
}
