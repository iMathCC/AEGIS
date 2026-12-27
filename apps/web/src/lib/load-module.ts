const KEY = 'aegis:recarga-por-arquivo';
const RETRY_AFTER_MS = 60_000;

/** O que a recuperação usa do navegador; trocado nos testes. */
export interface ModuleHost {
  readonly online: boolean;
  readonly storage: Pick<Storage, 'getItem' | 'setItem'>;
  readonly now: () => number;
  readonly reload: () => void;
}

function browserHost(): ModuleHost {
  return {
    online: navigator.onLine,
    storage: window.sessionStorage,
    now: Date.now,
    reload: () => window.location.reload(),
  };
}

function mayReload({ online, storage, now }: ModuleHost): boolean {
  if (!online) return false;
  try {
    if (now() - Number(storage.getItem(KEY) ?? 0) < RETRY_AFTER_MS) return false;
    storage.setItem(KEY, String(now()));
    return true;
  } catch {
    // Sem armazenamento não há como evitar recargas em sequência.
    return false;
  }
}

/**
 * Carrega o arquivo de uma tela. Depois de uma publicação, uma aba antiga pode pedir um arquivo
 * que não existe mais: a página recarrega uma vez, já no endereço de destino. Se não resolver,
 * o erro segue para a barreira de erro.
 */
export async function loadPageModule<T>(
  load: () => Promise<T>,
  host: () => ModuleHost = browserHost,
): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const current = host();
    if (!mayReload(current)) throw error;
    current.reload();
    // A página está saindo: não mostra erro enquanto isso.
    return new Promise<never>(() => undefined);
  }
}
