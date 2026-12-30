import { useState } from 'react';
import { failureMessage, isConflict, newIdempotencyKey } from '@/features/life/shared-helpers';

/** Uma gravação por vez; em conflito, recarrega para mostrar o que mudou em outra aba. */
export function useHabitAction(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: (idempotencyKey: string) => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action(newIdempotencyKey());
      reload();
      return true;
    } catch (cause) {
      setError(failureMessage(cause));
      if (isConflict(cause)) reload();
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
