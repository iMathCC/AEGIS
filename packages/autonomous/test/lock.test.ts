import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { acquireLock, getLockStatus, readLockFile, recoverLock, releaseLock } from '../src/lock.js';

function tempLock() {
  const dir = mkdtempSync(join(tmpdir(), 'pos-lock-'));
  return { dir, lockFile: join(dir, 'orchestrator.lock') };
}

describe('lock', () => {
  it('adquire e libera lock', () => {
    const { dir, lockFile } = tempLock();
    const lock = acquireLock(lockFile, dir, 'sess-1');
    expect(lock.pid).toBe(process.pid);
    expect(existsSync(lockFile)).toBe(true);
    releaseLock(lockFile, 'sess-1');
    expect(existsSync(lockFile)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('impede duas instâncias simultâneas', () => {
    const { dir, lockFile } = tempLock();
    acquireLock(lockFile, dir, 'sess-1');
    expect(() => acquireLock(lockFile, dir, 'sess-2')).toThrow(/Lock ativo/);
    releaseLock(lockFile, 'sess-1');
    rmSync(dir, { recursive: true, force: true });
  });

  it('detecta lock órfão (PID inexistente)', () => {
    const { dir, lockFile } = tempLock();
    writeFileSync(
      lockFile,
      JSON.stringify({
        pid: 99999999,
        sessionId: 'dead',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        state: 'active',
        repoRoot: dir,
        hostname: 'test',
      }),
    );
    const status = getLockStatus(lockFile);
    expect(status.exists).toBe(true);
    expect(status.pidAlive).toBe(false);
    expect(status.orphaned).toBe(true);
    expect(() => acquireLock(lockFile, dir, 'sess-2')).toThrow(/órfão/);
    rmSync(dir, { recursive: true, force: true });
  });

  it('recuperação explícita de lock órfão', () => {
    const { dir, lockFile } = tempLock();
    writeFileSync(
      lockFile,
      JSON.stringify({
        pid: 99999999,
        sessionId: 'dead',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        state: 'active',
        repoRoot: dir,
      }),
    );
    const rec = recoverLock(lockFile);
    expect(rec.recovered).toBe(true);
    expect(rec.reason).toBe('orphan-lock-removed');
    expect(existsSync(lockFile)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });

  it('não remove lock ativo sem força', () => {
    const { dir, lockFile } = tempLock();
    acquireLock(lockFile, dir, 'sess-1');
    const rec = recoverLock(lockFile, false);
    expect(rec.recovered).toBe(false);
    expect(rec.reason).toBe('active-pid');
    expect(existsSync(lockFile)).toBe(true);
    releaseLock(lockFile, 'sess-1');
    rmSync(dir, { recursive: true, force: true });
  });

  it('lock inválido/corrompido exige inspeção', () => {
    const { dir, lockFile } = tempLock();
    writeFileSync(lockFile, '{not-json', 'utf8');
    const status = getLockStatus(lockFile);
    expect(status.invalid).toBe(true);
    expect(() => readLockFile(lockFile)).toThrow(/corrompido/);
    const rec = recoverLock(lockFile, false);
    expect(rec.recovered).toBe(false);
    const rec2 = recoverLock(lockFile, true);
    expect(rec2.recovered).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it('lock incompleto/truncado é tratado como inválido e não removido automaticamente', () => {
    const { dir, lockFile } = tempLock();
    writeFileSync(lockFile, '{"pid":123', 'utf8');
    const status = getLockStatus(lockFile);
    expect(status.invalid).toBe(true);
    expect(() => acquireLock(lockFile, dir, 'sess-x')).toThrow(/inválido|corrompido/);
    const rec = recoverLock(lockFile, false);
    expect(rec.recovered).toBe(false);
    const forced = recoverLock(lockFile, true);
    expect(forced.recovered).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});
