import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Exportação em CSV', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('baixa o CSV de uma tabela com os dados salvos', async ({ page, context }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E CSV',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/leitura');
    const goal = page.getByRole('region', { name: 'Meta semanal de leitura' });
    await goal.getByLabel('Páginas por semana').fill('90');
    await goal.getByRole('button', { name: 'Salvar meta' }).click();
    await expect(goal).toContainText('0 de 90 páginas esta semana');

    await page.goto('/configuracoes');
    const exporter = page.getByRole('region', { name: 'Exportar meus dados' });
    await exporter.locator('select').selectOption('personal_records');
    const download = page.waitForEvent('download');
    await exporter.getByRole('button', { name: 'Baixar CSV' }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^aegis-personal_records-\d{4}-\d{2}-\d{2}\.csv$/);
    const path = await file.path();
    const text = readFileSync(path, 'utf8');
    expect(text.startsWith('\uFEFF')).toBe(true);
    expect(text).toContain('kind');
    expect(text).toContain('reading_goal');
    await expect(page.getByRole('status').filter({ hasText: 'linhas em aegis-' })).toBeVisible();
  });
});
