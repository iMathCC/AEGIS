import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { LockInfo } from './types.ts';

export class LockError extends Error {
  code: 'LOCK_HELD' | 'LOCK_INVALID' | 'LOCK_IO';
  lock?: LockInfo;
  constructor(code: LockError['code'], message: string, lock?: LockInfo) {
    super(message);
    this.code = code;
    this.lock = lock;
  }
}

export function createLockSessionId(): string {
  return randomUUID();
}

export function readLockFile(lockFile: string): LockInfo | null {
  if (!existsSync(lockFile)) return null;
  try {
    const raw = readFileSync(lockFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LockInfo>;
    if (
      typeof parsed.pid !== 'number' ||
      typeof parsed.sessionId !== 'string' ||
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.updatedAt !== 'string' ||
      typeof parsed.state !== 'string' ||
      typeof parsed.repoRoot !== 'string'
    ) {
      throw new LockError('LOCK_INVALID', `Lock inválido ou corrompido: ${lockFile}`);
    }
    return parsed as LockInfo;
  } catch (err) {
    if (err instanceof LockError) throw err;
    throw new LockError(
      'LOCK_INVALID',
      `Lock inválido ou corrompido: ${lockFile}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ESRCH') return false;
    if (code === 'EPERM') return true;
    return false;
  }
}

export function getLockStatus(lockFile: string): {
  exists: boolean;
  lock: LockInfo | null;
  pidAlive: boolean;
  orphaned: boolean;
  stale: boolean;
  invalid: boolean;
  error?: string;
} {
  try {
    const lock = readLockFile(lockFile);
    if (!lock)
      return {
        exists: false,
        lock: null,
        pidAlive: false,
        orphaned: false,
        stale: false,
        invalid: false,
      };
    const pidAlive = isProcessAlive(lock.pid);
    const stale = !pidAlive;
    return {
      exists: true,
      lock,
      pidAlive,
      orphaned: stale,
      stale,
      invalid: false,
    };
  } catch (err) {
    return {
      exists: existsSync(lockFile),
      lock: null,
      pidAlive: false,
      orphaned: false,
      stale: false,
      invalid: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/* lock acquisition uses exclusive create (wx) to avoid races. */

export function acquireLock(
  lockFile: string,
  repoRoot: string,
  sessionId = createLockSessionId(),
): LockInfo {
  mkdirSync(dirname(lockFile), { recursive: true });
  const now = new Date().toISOString();
  const lock: LockInfo = {
    pid: process.pid,
    sessionId,
    createdAt: now,
    updatedAt: now,
    state: 'active',
    repoRoot,
    hostname: hostname(),
  };

  if (existsSync(lockFile)) {
    const status = getLockStatus(lockFile);
    if (status.invalid) {
      throw new LockError(
        'LOCK_INVALID',
        status.error ?? `Lock inválido: ${lockFile}`,
        status.lock ?? undefined,
      );
    }
    if (status.lock && status.pidAlive) {
      throw new LockError(
        'LOCK_HELD',
        `Lock ativo em ${lockFile} (pid=${status.lock.pid}, session=${status.lock.sessionId}, state=${status.lock.state}).`,
        status.lock,
      );
    }
    throw new LockError(
      'LOCK_HELD',
      `Lock órfão/inativo detectado em ${lockFile}. Use recover-lock explicitamente após inspeção.`,
      status.lock ?? undefined,
    );
  }

  // Exclusive create to avoid race.
  const tmp = `${lockFile}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(lock, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'w',
  });
  try {
    unlinkSync(tmp);
  } catch {
    // ignore temp cleanup failure
  }
  try {
    writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
      flag: 'wx',
    });
    return lock;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') {
      const status = getLockStatus(lockFile);
      throw new LockError(
        'LOCK_HELD',
        status.lock
          ? `Lock ativo/concorrente em ${lockFile} (pid=${status.lock.pid}, session=${status.lock.sessionId}).`
          : `Lock concorrente detectado em ${lockFile}.`,
        status.lock ?? undefined,
      );
    }
    throw new LockError(
      'LOCK_IO',
      `Falha ao adquirir lock: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export function updateLock(
  lockFile: string,
  patch: Partial<Pick<LockInfo, 'state' | 'updatedAt'>>,
): LockInfo {
  const lock = readLockFile(lockFile);
  if (!lock) throw new LockError('LOCK_INVALID', `Lock não encontrado: ${lockFile}`);
  if (lock.pid !== process.pid) {
    throw new LockError('LOCK_HELD', `Lock pertence a outro processo (pid=${lock.pid}).`, lock);
  }
  const next: LockInfo = {
    ...lock,
    ...patch,
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  };
  mkdirSync(dirname(lockFile), { recursive: true });
  const tmp = `${lockFile}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  renameSync(tmp, lockFile);
  return next;
}

export function releaseLock(lockFile: string, sessionId?: string): void {
  if (!existsSync(lockFile)) return;
  const lock = readLockFile(lockFile);
  if (!lock) return;
  if (sessionId && lock.sessionId !== sessionId) return;
  if (lock.pid !== process.pid) {
    throw new LockError(
      'LOCK_HELD',
      `Não é seguro remover lock de outro processo (pid=${lock.pid}).`,
      lock,
    );
  }
  unlinkSync(lockFile);
}

export function recoverLock(
  lockFile: string,
  force = false,
): { recovered: boolean; previous: LockInfo | null; reason: string } {
  const status = getLockStatus(lockFile);
  if (!status.exists) return { recovered: false, previous: null, reason: 'no-lock' };
  if (status.invalid) {
    if (!force) {
      return { recovered: false, previous: null, reason: 'invalid-lock-requires-force' };
    }
    unlinkSync(lockFile);
    return { recovered: true, previous: null, reason: 'invalid-lock-removed-with-force' };
  }
  const lock = status.lock!;
  if (status.pidAlive && !force) {
    return { recovered: false, previous: lock, reason: 'active-pid' };
  }
  if (status.pidAlive && force) {
    // Explicit force requested - still dangerous, but caller asked. Do not do this by default.
    unlinkSync(lockFile);
    return { recovered: true, previous: lock, reason: 'active-pid-removed-with-force' };
  }
  unlinkSync(lockFile);
  return { recovered: true, previous: lock, reason: 'orphan-lock-removed' };
}
