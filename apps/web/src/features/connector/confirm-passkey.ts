import { startAuthentication } from '@simplewebauthn/browser';
import { ApiError, authApi } from '@/lib/api';

/** Executa a ação; se a API exigir passkey recente (403), pede a confirmação uma vez e repete. */
export async function withRecentPasskey<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 403) throw error;
    const options = await authApi.reauthOptions();
    const credential = await startAuthentication({ optionsJSON: options.options });
    await authApi.reauthVerify({ challengeId: options.challengeId, credential });
    return action();
  }
}
