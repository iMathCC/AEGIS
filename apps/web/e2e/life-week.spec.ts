import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Revisão semanal integrada às áreas da vida', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('mostra finanças, treino e saúde da semana, com e sem registros', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Revisão',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    // Cria uma tarefa para a revisão ter conteúdo (a página exige atividade real).
    await page.goto('/');
    const form = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await form.getByLabel('Título da tarefa').fill('Tarefa da revisão E2E');
    await form.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();

    // Semana sem registros de vida: dizemos "sem registro", nunca zeros como fato.
    await page.goto('/revisao');
    const life = page.getByRole('region', { name: 'Áreas da vida na semana' });
    await expect(life).toBeVisible();
    await expect(life).toContainText('Sem lançamentos nesta semana.');
    await expect(life).toContainText('Nenhuma sessão registrada.');
    await expect(life).toContainText('Nenhum registro de saúde.');

    // Registra treino e saúde pelo caderninho e confere a revisão.
    await page.goto('/treinamento');
    const training = page.getByRole('region', { name: 'Registrar do caderno' });
    await training.getByLabel('Anotações do caderno').fill('Corrida 5km 30min');
    await training.getByRole('button', { name: 'Interpretar' }).click();
    await training.getByRole('button', { name: 'Salvar 1 registro(s)' }).click();
    await expect(training.getByText('Salvo.')).toBeVisible();
    await page.goto('/saude');
    const health = page.getByRole('region', { name: 'Registrar do caderno' });
    await health.getByLabel('Anotações do caderno').fill('Peso 72; Dormi 8h');
    await health.getByRole('button', { name: 'Interpretar' }).click();
    await health.getByRole('button', { name: 'Salvar 2 registro(s)' }).click();
    await expect(health.getByText('Salvo.')).toHaveCount(2);

    await page.goto('/revisao');
    const after = page.getByRole('region', { name: 'Áreas da vida na semana' });
    await expect(after).toContainText('1 sessão(ões)');
    await expect(after).toContainText('1 de 7 dias com registro');
    await expect(after).toContainText('2 métrica(s) acompanhada(s).');
  });
});
