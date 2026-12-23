import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Carreira e leitura — oportunidades e meta semanal', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('oportunidade com alerta, edição, remoção e meta de leitura persistem', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Pipeline',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/carreira');
    await expect(page.getByText('Nenhuma oportunidade acompanhada')).toBeVisible();
    await page.getByRole('button', { name: 'Nova oportunidade' }).click();
    const form = page.getByRole('form', { name: 'Oportunidade' });
    // Sem empresa e cargo: recusa e explica.
    await form.getByRole('button', { name: 'Salvar oportunidade' }).click();
    await expect(form.getByRole('alert')).toContainText('Informe empresa e cargo');
    await form.getByLabel('Empresa').fill('Acme E2E');
    await form.getByLabel('Cargo').fill('Engenheira');
    await form.getByLabel('Etapa').selectOption('entrevista');
    await form.getByLabel('Próximo passo', { exact: true }).fill('Conversa técnica');
    await form.getByLabel('Data do próximo passo').fill('2020-01-01');
    await form.getByRole('button', { name: 'Salvar oportunidade' }).click();

    const card = page.getByRole('listitem').filter({ hasText: 'Acme E2E' });
    await expect(card).toContainText('Engenheira');
    await expect(card).toContainText('Entrevista');
    await expect(card).toContainText('Próximo passo atrasado');

    // Edita a etapa para encerrada: o alerta some.
    await card.getByRole('button', { name: 'Editar' }).click();
    await page
      .getByRole('form', { name: 'Oportunidade' })
      .getByLabel('Etapa')
      .selectOption('encerrada');
    await page
      .getByRole('form', { name: 'Oportunidade' })
      .getByRole('button', { name: 'Salvar oportunidade' })
      .click();
    await expect(card).toContainText('Encerrada');
    await expect(card).not.toContainText('Próximo passo atrasado');

    await page.reload();
    await expect(page.getByRole('listitem').filter({ hasText: 'Acme E2E' })).toContainText(
      'Encerrada',
    );

    // Remove (confirmação nativa).
    page.once('dialog', (dialog) => void dialog.accept());
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Acme E2E' })
      .getByRole('button', { name: 'Remover' })
      .click();
    await expect(page.getByText('Nenhuma oportunidade acompanhada')).toBeVisible();

    // Meta semanal de leitura.
    await page.goto('/leitura');
    const goal = page.getByRole('region', { name: 'Meta semanal de leitura' });
    await goal.getByLabel('Páginas por semana').fill('0');
    await goal.getByRole('button', { name: 'Salvar meta' }).click();
    await expect(page.getByRole('alert')).toContainText('entre 1 e 10000');
    await goal.getByLabel('Páginas por semana').fill('120');
    await goal.getByRole('button', { name: 'Salvar meta' }).click();
    await expect(goal).toContainText('0 de 120 páginas esta semana');
    await page.reload();
    await expect(page.getByRole('region', { name: 'Meta semanal de leitura' })).toContainText(
      '0 de 120 páginas esta semana',
    );
  });

  test('falhas de rede, limite e servidor viram mensagens claras e permitem tentar de novo', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Erros',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/leitura');
    const goal = page.getByRole('region', { name: 'Meta semanal de leitura' });
    const save = async () => {
      await goal.getByLabel('Páginas por semana').fill('80');
      await goal.getByRole('button', { name: 'Salvar meta' }).click();
    };
    const pattern = '**/api/v1/personal-records/**';

    await page.route(pattern, (route) => route.abort('internetdisconnected'));
    await save();
    await expect(page.getByRole('alert')).toContainText('Sem conexão com o servidor');
    await page.unroute(pattern);

    await page.route(pattern, (route) =>
      route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'x' } }),
      }),
    );
    await save();
    await expect(page.getByRole('alert')).toContainText('Muitas tentativas');
    await page.unroute(pattern);

    await page.route(pattern, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'INTERNAL', message: 'x' } }),
      }),
    );
    await save();
    await expect(page.getByRole('alert')).toContainText('não foram alterados');
    await page.unroute(pattern);

    // Sem a falha injetada, a mesma tela grava normalmente.
    await save();
    await expect(goal).toContainText('0 de 80 páginas esta semana');
  });
});
