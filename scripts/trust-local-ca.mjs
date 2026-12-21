#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ENV_DIR, TOOLS_DIR } from './lib/physical-env-dir.mjs';

/**
 * Confia no CA local exclusivamente para o armazenamento NSS do usuário usado
 * por Edge/Chromium no Linux (`~/.pki/nssdb`). Não altera o armazenamento do
 * sistema, não desabilita TLS e não toca em certificados de produção.
 */
const NICKNAME = 'Personal OS Local Test CA';

function readEnvironment() {
  const path = join(ENV_DIR, 'environment.json');
  if (!existsSync(path)) {
    throw new Error(
      'Ambiente físico não preparado. Execute: node scripts/prepare-physical-env.mjs',
    );
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function findCertutil() {
  const candidates = [
    process.env.CERTUTIL,
    join(TOOLS_DIR, 'root/usr/bin/certutil'),
    '/usr/bin/certutil',
    '/usr/local/bin/certutil',
  ].filter((value) => typeof value === 'string' && value.length > 0);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  for (const dir of (process.env.PATH ?? '').split(':')) {
    const candidate = join(dir, 'certutil');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function run(certutil, args) {
  const result = spawnSync(certutil, args, { encoding: 'utf8' });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

export function trustLocalCa() {
  const env = readEnvironment();
  const certutil = findCertutil();
  if (certutil === null) {
    throw new Error(
      'certutil não encontrado. Instale o pacote libnss3-tools (Ubuntu/Debian) ou defina CERTUTIL.',
    );
  }
  const dbDir = join(homedir(), '.pki', 'nssdb');
  mkdirSync(dbDir, { recursive: true });
  const db = `sql:${dbDir}`;

  if (!existsSync(join(dbDir, 'cert9.db'))) {
    const init = run(certutil, ['-N', '-d', db, '--empty-password']);
    if (init.status !== 0) throw new Error(`Falha ao criar NSS DB: ${init.stderr || init.stdout}`);
  }

  const current = run(certutil, ['-L', '-d', db, '-n', NICKNAME, '-a']);
  if (current.status === 0) {
    const currentBody = current.stdout.replace(/-----[^-]+-----/gu, '').replace(/\s+/gu, '');
    const desiredBody = readFileSync(env.caCertPath, 'utf8')
      .replace(/-----[^-]+-----/gu, '')
      .replace(/\s+/gu, '');
    if (currentBody === desiredBody) return { certutil, db, changed: false };
    const removed = run(certutil, ['-D', '-d', db, '-n', NICKNAME]);
    if (removed.status !== 0) {
      throw new Error(`Falha ao substituir CA antiga: ${removed.stderr || removed.stdout}`);
    }
  }

  const added = run(certutil, ['-A', '-d', db, '-t', 'C,,', '-n', NICKNAME, '-i', env.caCertPath]);
  if (added.status !== 0) throw new Error(`Falha ao confiar no CA local: ${added.stderr}`);
  return { certutil, db, changed: true };
}

if (import.meta.main) {
  const result = trustLocalCa();
  console.log(
    result.changed
      ? `CA local adicionado ao NSS do usuário: ${result.db}`
      : `CA local já confiável no NSS do usuário: ${result.db}`,
  );
}
