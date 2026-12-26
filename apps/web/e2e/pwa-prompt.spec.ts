import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  SETUP_TOKEN,
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
} from './helpers/browser-env';

const INSTALL_TEXT = 'Instale o AEGIS para abrir em modo standalone.';
const UPDATE_TEXT = /Uma nova versão está pronta/;
const DESKTOP = { width: 1280, height: 720 };
const MOBILE = { width: 360, height: 740 };

/** O Chromium headless não emite o evento sozinho; o app só depende do evento. */
async function offerInstall(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })),
  );
}

/** Simula um service worker novo à espera, sem precisar publicar um segundo build. */
async function simulateWaitingServiceWorker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    ServiceWorkerContainer.prototype.register = (url) => {
      const waiting = Object.assign(new EventTarget(), {
        scriptURL: new URL(url, location.href).href,
        state: 'installed',
        postMessage: () => undefined,
      });
      const registration = Object.assign(new EventTarget(), {
        waiting,
        installing: null,
        active: null,
      });
      return Promise.resolve(registration as unknown as ServiceWorkerRegistration);
    };
  });
}

/** `trial` faz a checagem real de alvo do clique (falha se algo cobrir) sem clicar. */
async function expectClickable(page: Page, targets: readonly Locator[]): Promise<void> {
  for (const viewport of [DESKTOP, MOBILE]) {
    await page.setViewportSize(viewport);
    for (const target of targets) await target.click({ trial: true, timeout: 5_000 });
  }
}

test.describe('avisos da PWA não cobrem ações', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Passkey virtual só no Chromium.');

  test('sugestão de instalação espera o login', async ({ page, context }) => {
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await page.setViewportSize(DESKTOP);
    await page.goto('/');
    await page.getByRole('button', { name: 'Primeiro acesso' }).click();
    await page.getByLabel('Token de setup').fill(SETUP_TOKEN);
    await page.getByLabel('Nome de exibição').fill('Teste PWA');
    await page.getByRole('button', { name: 'Criar passkey' }).click();
    await expect(page.getByRole('heading', { name: 'Guarde seus códigos' })).toBeVisible();

    await offerInstall(page);
    await page.getByRole('checkbox').check();
    const proceed = page.getByRole('button', { name: 'Continuar' });
    await expectClickable(page, [proceed]);
    await expect(page.getByText(INSTALL_TEXT)).toHaveCount(0);
    await proceed.click();

    // O evento recebido antes do login não se perde: a sugestão aparece com a sessão aberta.
    await expect(page.getByText(INSTALL_TEXT)).toBeVisible();
    await page.setViewportSize(MOBILE);
    const quickNav = page.getByRole('navigation', { name: 'Navegação rápida' });
    for (const name of ['Capturar tarefa', 'Mais']) {
      await quickNav.getByRole('button', { name }).click({ trial: true, timeout: 5_000 });
    }
    await page.getByRole('button', { name: 'Agora não' }).click();
    await expect(page.getByText(INSTALL_TEXT)).toHaveCount(0);
  });

  test('aviso de nova versão fica acessível sem cobrir o acesso', async ({ page }) => {
    await simulateWaitingServiceWorker(page);
    await page.goto('/');
    const notice = page.getByRole('status').filter({ hasText: UPDATE_TEXT });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await expect(notice).toBeVisible();
    await expectClickable(page, [
      button('Atualizar'),
      button('Agora não'),
      button('Entrar com passkey'),
      button('Primeiro acesso'),
      button('Recuperar acesso'),
    ]);

    await button('Primeiro acesso').click();
    await expectClickable(page, [button('Atualizar'), button('Criar passkey'), button('Voltar')]);
    await button('Voltar').click();
    await button('Recuperar acesso').click();
    await expectClickable(page, [button('Atualizar'), button('Validar código'), button('Voltar')]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);

    await button('Agora não').click();
    await expect(notice).toHaveCount(0);
  });
});
