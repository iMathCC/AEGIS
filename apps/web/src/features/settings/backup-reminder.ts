/**
 * Lembrete de backup: guarda neste aparelho a data da última exportação completa (JSON) e diz
 * há quantos dias foi. Não é um controle de segurança nem fala com o servidor: só um empurrão.
 * Limite conhecido: o registro é por aparelho/navegador, não por conta.
 */
export const BACKUP_REMINDER_VERSION = 'backup-reminder-v1';

export const BACKUP_KEY = 'aegis:last-full-export:v1';
export const BACKUP_REMINDER_DAYS = 30;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function markBackupDone(now: Date = new Date(), store?: Store): void {
  try {
    (store ?? localStorage).setItem(BACKUP_KEY, now.toISOString());
  } catch {
    // armazenamento indisponível: o lembrete continua aparecendo, sem prejuízo
  }
}

/** Dias desde a última exportação; `null` se nunca (ou ilegível); nunca negativo. */
export function daysSinceBackup(now: Date = new Date(), store?: Store): number | null {
  try {
    const raw = (store ?? localStorage).getItem(BACKUP_KEY);
    if (raw === null) return null;
    const then = Date.parse(raw);
    if (Number.isNaN(then)) return null;
    return Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
  } catch {
    return null;
  }
}
