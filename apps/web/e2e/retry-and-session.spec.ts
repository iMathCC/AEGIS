import { expect, test } from '@playwright/test';
import {
  d1Json,
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('resposta perdida e sessão expirada', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('reenviar não duplica, e o login devolve o que foi digitado', async ({ page, context }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Reenvio',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    // A API grava, mas a conexão cai antes de a resposta chegar ao navegador.
    const form = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    let lost = 0;
    await page.route('**/api/v1/tasks', async (route) => {
      if (route.request().method() !== 'POST' || lost > 0) return route.fallback();
      lost += 1;
      await route.fetch();
      await route.abort('connectionreset');
    });
    await page.goto('/#captura');
    await form.getByLabel('Título da tarefa').fill('Tarefa enviada duas vezes');
    await form.getByRole('button', { name: /Registrar tarefa/ }).click();
    await expect(page.getByText('Sem conexão com o servidor', { exact: false })).toBeVisible();
    await form.getByRole('button', { name: /Registrar tarefa/ }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();
    expect(lost).toBe(1);
    expect(
      d1Json<{ total: number }>(
        "SELECT COUNT(*) AS total FROM tasks WHERE title = 'Tarefa enviada duas vezes';",
      )[0]?.total,
    ).toBe(1);

    // Sessão revogada em outro lugar enquanto o formulário de Carreira está aberto.
    await page.goto('/carreira');
    await page.getByRole('button', { name: 'Nova oportunidade' }).click();
    const opportunity = page.getByRole('form', { name: 'Oportunidade' });
    await opportunity.getByLabel('Empresa').fill('Empresa Sintética');
    await opportunity.getByLabel('Cargo').fill('Cargo Sintético');
    await context.clearCookies();
    await opportunity.getByRole('button', { name: 'Salvar oportunidade' }).click();

    const login = page.getByRole('button', { name: 'Entrar com passkey' });
    await expect(login).toBeVisible();
    await expect(page.getByText('Sua sessão expirou', { exact: false })).toBeVisible();
    // Nada privado fica visível, nem pela paleta de comandos.
    await expect(opportunity).toBeHidden();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Paleta de comandos' })).toBeHidden();

    await login.click();
    await expect(opportunity.getByLabel('Empresa')).toHaveValue('Empresa Sintética');
    await expect(opportunity.getByLabel('Cargo')).toHaveValue('Cargo Sintético');
    await opportunity.getByRole('button', { name: 'Salvar oportunidade' }).click();
    await expect(opportunity).toBeHidden();
    await expect(page.getByText('Empresa Sintética').first()).toBeVisible();

    // Sair por vontade própria continua descartando a tela.
    await page.getByRole('button', { name: 'Encerrar sessão' }).click();
    await expect(login).toBeVisible();
    await expect(page.getByText('Sua sessão expirou', { exact: false })).toHaveCount(0);
    await expect(page.locator('#main-content')).toHaveCount(0);
  });
});
