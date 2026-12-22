import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('D36 fluxo diário (ambiente isolado)', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'CDP virtual authenticator só no Chromium.',
  );
  test('fluxo diário completo com persistência local de reflexão', async ({ page, context }) => {
    test.setTimeout(180_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'D36 Usuario',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey D36',
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Agora: próxima ação recomendada' }),
    ).toBeVisible();

    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await taskForm.getByLabel('Título da tarefa').fill('Tarefa D36 concluir');
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();

    const nextAction = page.getByRole('region', { name: 'Agora: próxima ação recomendada' });

    await page.goto('/');
    await expect(nextAction.getByText('Tarefa D36 concluir')).toBeVisible();
    await nextAction.getByRole('button', { name: 'Iniciar' }).click();
    await expect(page.getByText('Tarefa iniciada. O status foi atualizado.')).toBeVisible();

    await page.goto('/');
    await expect(nextAction.getByText('Tarefa D36 concluir')).toBeVisible();
    await nextAction.getByRole('button', { name: 'Concluir' }).click();
    await expect(
      page.getByText('Tarefa concluída. Os indicadores foram atualizados.'),
    ).toBeVisible();

    await page.goto('/');
    await taskForm.getByLabel('Título da tarefa').fill('Tarefa D36 adiar');
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();

    await page.goto('/');
    await expect(nextAction.getByText('Tarefa D36 adiar')).toBeVisible();
    await nextAction.getByRole('button', { name: 'Adiar 1 dia' }).click();
    await expect(page.getByText(/Tarefa adiada para/)).toBeVisible();

    const studyForm = page.getByRole('form', { name: 'Registrar sessão de estudo' });
    await studyForm.getByLabel('Tópico estudado').fill('Estudo D36');
    await studyForm.getByLabel('Duração em minutos').fill('25');
    await studyForm.getByRole('button', { name: 'Registrar estudo' }).click();
    await expect(page.getByText('Sessão de estudo registrada no fuso da conta.')).toBeVisible();

    const observationForm = page.getByRole('form', { name: 'Registrar observação rápida' });
    await observationForm
      .getByLabel('Tarefa relacionada (opcional)')
      .selectOption({ label: 'Tarefa D36 adiar' });
    await observationForm.getByLabel('Título do registro').fill('Observação D36');
    await observationForm
      .getByLabel('Detalhe ou evidência (opcional)')
      .fill('Resultado percebido após a sessão de estudo.');
    await observationForm.getByRole('button', { name: 'Registrar observação' }).click();
    await expect(
      page.getByText('Observação registrada com a data local da conta. O Cockpit foi atualizado.'),
    ).toBeVisible();
    await expect(page.getByText('Observação D36')).toBeVisible();

    await page.goto('/revisao-diaria');
    await expect(page.locator('#daily-review-title')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Planejado ou relevante hoje' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Executado' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pendente / transferir' })).toBeVisible();
    await expect(page.getByText(/Tarefa D36 concluir/)).toBeVisible();

    const reflection = page.getByLabel('O que aprendi ou quero ajustar? (opcional)');
    await reflection.fill('Reflexão D36 local');
    await page.getByRole('button', { name: 'Salvar rascunho local' }).click();
    await expect(page.getByText(/rascunho local salvo/)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel('O que aprendi ou quero ajustar? (opcional)')).toHaveValue(
      'Reflexão D36 local',
    );
  });
});
