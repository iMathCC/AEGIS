import { expect, test } from '@playwright/test';
import {
  d1Json,
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('visão de vida', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('pode ser editada duas vezes seguidas pela tela', async ({ page, context }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page);

    await page.goto('/estrategia');
    const section = page.getByRole('region', { name: 'Visão de vida' });
    const statement = section.getByLabel('Declaração de visão');
    await statement.fill('Primeira');
    await section.getByRole('button', { name: 'Salvar visão' }).click();
    await expect(section.getByRole('heading')).toHaveText('Visão — versão 1');

    for (const [version, text] of [
      [2, 'Segunda'],
      [3, 'Terceira'],
    ] as const) {
      await statement.fill(text);
      await section.getByRole('button', { name: 'Salvar nova versão' }).click();
      await expect(section.getByRole('heading')).toHaveText(`Visão — versão ${version}`);
      await expect(statement).toHaveValue(text);
    }
    await expect(page.getByText('Não foi possível salvar')).toHaveCount(0);
    await page.reload();
    await expect(statement).toHaveValue('Terceira');
    expect(
      d1Json('SELECT version, statement, status FROM life_vision_versions ORDER BY version'),
    ).toEqual([
      { version: 1, statement: 'Primeira', status: 'superseded' },
      { version: 2, statement: 'Segunda', status: 'superseded' },
      { version: 3, statement: 'Terceira', status: 'active' },
    ]);
  });
});
