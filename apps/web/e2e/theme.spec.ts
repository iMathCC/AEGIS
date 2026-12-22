import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Tema claro/escuro', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('escolha de tema persiste ao recarregar e vale para o sistema quando automático', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await page.emulateMedia({ colorScheme: 'light' });
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Tema',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });
    await page.goto('/configuracoes');
    const html = page.locator('html');

    // Automático + sistema claro => claro.
    await expect(html).not.toHaveClass(/dark/);

    await page.getByLabel(/Escuro — Gabinete/).check();
    await expect(html).toHaveClass(/dark/);
    await page.reload();
    await expect(html).toHaveClass(/dark/);
    await expect(page.getByLabel(/Escuro — Gabinete/)).toBeChecked();

    await page.getByLabel(/Claro — Mármore/).check();
    await expect(html).not.toHaveClass(/dark/);
    await page.reload();
    await expect(html).not.toHaveClass(/dark/);

    // Automático segue o sistema.
    await page.getByLabel(/Automático/).check();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveClass(/dark/);
  });
});
