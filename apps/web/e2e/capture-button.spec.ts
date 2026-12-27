import { expect, test } from '@playwright/test';
import { openNewAccount, resetIsolatedBrowserEnv } from './helpers/browser-env';

test.describe('Botão "Capturar tarefa"', () => {
  test('o passo "Capturar tarefa" dos primeiros passos leva o foco ao campo de captura', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await openNewAccount(context, page, {
      displayName: 'Usuário E2E Captura',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });
    await page.goto('/');
    const capture = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await expect(capture).toBeVisible();
    await page.getByRole('button', { name: /Capturar tarefa/ }).click();
    await expect(capture.locator('input').first()).toBeFocused();
  });
});
