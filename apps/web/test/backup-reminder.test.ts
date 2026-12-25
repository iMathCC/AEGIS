import { describe, expect, it } from 'vitest';
import {
  BACKUP_KEY,
  daysSinceBackup,
  markBackupDone,
} from '../src/features/settings/backup-reminder';

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('registro local do último backup', () => {
  it('nunca exportou: null', () => expect(daysSinceBackup(new Date(), fakeStore())).toBeNull());
  it('conta os dias inteiros e nunca fica negativo', () => {
    const store = fakeStore();
    markBackupDone(new Date('2026-12-01T12:00:00Z'), store);
    expect(daysSinceBackup(new Date('2026-12-25T11:00:00Z'), store)).toBe(23);
    expect(daysSinceBackup(new Date('2026-11-01T00:00:00Z'), store)).toBe(0);
  });
  it('valor corrompido conta como nunca', () => {
    expect(daysSinceBackup(new Date(), fakeStore({ [BACKUP_KEY]: 'lixo' }))).toBeNull();
  });
  it('armazenamento que falha não derruba nada', () => {
    const broken = {
      getItem: () => {
        throw new Error('bloqueado');
      },
      setItem: () => {
        throw new Error('bloqueado');
      },
    };
    expect(() => markBackupDone(new Date(), broken)).not.toThrow();
    expect(daysSinceBackup(new Date(), broken)).toBeNull();
  });
});
