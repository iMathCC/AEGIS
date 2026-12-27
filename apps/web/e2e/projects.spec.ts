import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Projetos — marcos', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('criar projeto, adicionar marcos e manter depois de recarregar', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Projetos',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/projetos');
    await page.getByRole('button', { name: 'Novo projeto' }).click();
    await page.getByLabel('Título', { exact: true }).fill('Projeto E2E');
    await page.locator('form').getByRole('button', { name: 'Criar projeto' }).click();
    await expect(page.getByText('Projeto criado.')).toBeVisible();

    const open = () =>
      page
        .getByRole('button', { name: /Projeto E2E/ })
        .first()
        .click();
    const milestones = page.getByRole('region', { name: 'Marcos do projeto' });
    await open();
    // Dois seguidos: cada marco muda a versão do projeto, e o segundo precisa usar a nova.
    for (const title of ['Primeiro marco', 'Segundo marco']) {
      await milestones.getByLabel('Novo marco').fill(title);
      await milestones.getByRole('button', { name: 'Adicionar marco' }).click();
      await expect(milestones.getByRole('listitem').filter({ hasText: title })).toBeVisible();
    }

    await page.reload();
    await open();
    await expect(milestones.getByRole('listitem')).toHaveCount(2);
  });
});
