import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPageModule, type ModuleHost } from '@/lib/load-module';

const gone = () => Promise.reject(new TypeError('arquivo ausente'));

function fakeHost(over: Partial<ModuleHost> = {}) {
  const saved = new Map<string, string>();
  const reload = vi.fn();
  const host: ModuleHost = {
    online: true,
    now: () => 1_000_000,
    storage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => void saved.set(key, value),
    },
    reload,
    ...over,
  };
  return { host, reload };
}

/** Verdadeiro se a promessa ainda não terminou. */
const pending = async (promise: Promise<unknown>) =>
  (await Promise.race([promise, new Promise((done) => setTimeout(done, 5, 'pendente'))])) ===
  'pendente';

afterEach(() => vi.unstubAllGlobals());

describe('arquivo de tela ausente depois de uma publicação', () => {
  it('com o arquivo disponível, só carrega', async () => {
    const { host, reload } = fakeHost();
    await expect(
      loadPageModule(
        () => Promise.resolve('tela'),
        () => host,
      ),
    ).resolves.toBe('tela');
    expect(reload).not.toHaveBeenCalled();
  });

  it('recarrega uma vez, sem mostrar erro; se faltar de novo, informa', async () => {
    const { host, reload } = fakeHost();
    expect(await pending(loadPageModule(gone, () => host))).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    await expect(loadPageModule(gone, () => host)).rejects.toThrow('arquivo ausente');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('uma publicação posterior, mais de um minuto depois, pode recarregar de novo', async () => {
    let now = 1_000_000;
    const { host, reload } = fakeHost({ now: () => now });
    expect(await pending(loadPageModule(gone, () => host))).toBe(true);
    now += 60_000;
    expect(await pending(loadPageModule(gone, () => host))).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('sem internet ou sem armazenamento, não recarrega', async () => {
    const offline = fakeHost({ online: false });
    await expect(loadPageModule(gone, () => offline.host)).rejects.toThrow();
    const blocked = fakeHost({
      storage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('bloqueado');
        },
      },
    });
    await expect(loadPageModule(gone, () => blocked.host)).rejects.toThrow();
    expect(offline.reload).not.toHaveBeenCalled();
    expect(blocked.reload).not.toHaveBeenCalled();
  });

  it('por padrão usa a janela do navegador', async () => {
    const reload = vi.fn();
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('window', {
      sessionStorage: fakeHost().host.storage,
      location: { reload },
    });
    expect(await pending(loadPageModule(gone))).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
