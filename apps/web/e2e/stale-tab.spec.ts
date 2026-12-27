import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('aba aberta com a versão anterior', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'Passkey virtual só no Chromium.');
  // Sem service worker, a aba depende dos arquivos que estão no servidor.
  test.use({ serviceWorkers: 'block' });

  test('arquivo de tela que sumiu: recarrega e abre a tela; se persistir, informa', async ({
    page,
    context,
  }) => {
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Versão',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });
    // O servidor responde com o index.html no lugar de um arquivo que não existe mais.
    let missing = 1;
    await page.route('**/assets/{TasksPage,CareerPage}-*.js', async (route) => {
      if (missing <= 0) return route.continue();
      missing -= 1;
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    });
    const open = async (area: string, name: RegExp) => {
      await page
        .getByRole('navigation', { name: 'Navegação principal' })
        .getByRole('link', { name: area, exact: true })
        .click();
      await page.getByRole('main').getByRole('link', { name }).first().click();
    };

    let reloads = 0;
    page.on('load', () => (reloads += 1));
    await open('Planejar', /Tarefas/);
    await expect(page.getByRole('button', { name: /Nova tarefa/ }).first()).toBeVisible();
    await expect(page).toHaveURL(/\/tarefas$/);
    expect(reloads).toBe(1);

    missing = Number.POSITIVE_INFINITY;
    await open('Vida', /Carreira/);
    await expect(page.getByRole('alert')).toContainText('Não foi possível abrir esta tela');
    // O menu segue de pé e leva a outra tela.
    await open('Planejar', /Tarefas/);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
