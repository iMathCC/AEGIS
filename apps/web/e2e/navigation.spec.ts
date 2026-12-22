import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Navegação v2', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'WebAuthn virtual só no Chromium.');

  test('destinos, hubs, paleta de comandos e barra inferior', async ({ page, context }) => {
    test.setTimeout(180_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Navegação',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });
    const nav = page.getByRole('navigation', { name: 'Navegação principal' });

    await page.setViewportSize({ width: 1280, height: 800 });
    for (const label of ['Hoje', 'Semana', 'Planejar', 'Revisar', 'Vida']) {
      await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
    }

    // Hub: Planejar lista objetivos/projetos/tarefas e leva até eles.
    await nav.getByRole('link', { name: 'Planejar', exact: true }).click();
    await expect(page).toHaveURL(/\/planejar$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Planejar' })).toBeVisible();
    await page
      .getByRole('main')
      .getByRole('link', { name: /Projetos/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/projetos/);
    await expect(nav.getByRole('link', { name: 'Planejar', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );

    // Acessibilidade na troca de página: título da aba e foco no conteúdo.
    await nav.getByRole('link', { name: 'Semana', exact: true }).click();
    await expect(page).toHaveTitle('Semana · AEGIS');
    await expect(page.locator('#main-content')).toBeFocused();

    // Movimento reduzido: transições ficam praticamente instantâneas.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const duration = await nav
      .getByRole('link', { name: 'Hoje', exact: true })
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    expect(parseFloat(duration)).toBeLessThan(0.01);
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // Mapa meta → projeto → tarefa: estado vazio com próximo passo.
    await page.goto('/planejar');
    await page.getByRole('link', { name: /Mapa: meta/ }).click();
    await expect(page).toHaveURL(/\/planejar\/mapa$/);
    await expect(page.getByText('Ainda não há nada para mapear')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Criar uma meta' })).toBeVisible();

    // Paleta: Ctrl+K, busca sem acento, Enter navega.
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(palette).toBeVisible();
    await palette.getByRole('combobox').fill('revisao');
    await palette.getByRole('combobox').press('Enter');
    await expect(page).toHaveURL(/\/revisao/);
    await expect(palette).toBeHidden();

    // Paleta: captura rápida leva ao campo de tarefa.
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('option', { name: /Nova tarefa/ })).toBeVisible();
    await page.getByRole('combobox', { name: 'Buscar página ou ação' }).press('Enter');
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.locator('form[aria-label="Registrar tarefa rápida"] input').first(),
    ).toBeFocused();

    // Celular: barra inferior com captura central e Mais.
    await page.setViewportSize({ width: 390, height: 844 });
    const bar = page.getByRole('navigation', { name: 'Navegação rápida' });
    await expect(bar).toBeVisible();
    await bar.getByRole('link', { name: 'Semana' }).click();
    await expect(page).toHaveURL(/planejamento\/semana/);
    await bar.getByRole('button', { name: 'Mais' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
