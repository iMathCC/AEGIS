import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Finanças — fluxo de uso diário', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('configura, lança despesa e receita, vê o mês e persiste após recarregar', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Finanças',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/financas');
    const setup = page.getByRole('form', { name: 'Configurar finanças' });
    await expect(setup).toBeVisible();
    await setup.getByLabel('Saldo atual (R$)').fill('-1.000,00');
    await setup.getByRole('button', { name: 'Começar' }).click();

    const quick = page.getByRole('form', { name: 'Lançamento rápido' });
    await expect(quick).toBeVisible();

    // Valor inválido não grava e explica.
    await quick.getByLabel('Valor (R$)').fill('abc');
    await quick.getByLabel('Descrição').fill('Teste');
    await quick.getByRole('button', { name: 'Registrar' }).click();
    await expect(quick.getByRole('status')).toContainText('valor válido');

    await quick.getByLabel('Valor (R$)').fill('25,90');
    await quick.getByLabel('Descrição').fill('Almoço E2E');
    await quick.getByLabel('Categoria').selectOption({ label: 'Alimentação fora' });
    await quick.getByRole('button', { name: 'Registrar' }).click();
    await expect(quick.getByRole('status')).toContainText('Despesa registrada');

    await quick.getByRole('button', { name: 'Receita' }).click();
    await quick.getByLabel('Valor (R$)').fill('3.000,00');
    await quick.getByLabel('Descrição').fill('Salário E2E');
    await quick.getByLabel('Categoria').selectOption({ label: 'Salário' });
    await quick.getByRole('button', { name: 'Registrar' }).click();
    await expect(quick.getByRole('status')).toContainText('Receita registrada');

    const summary = page.getByRole('region', { name: 'Resumo do mês' });
    await expect(summary).toContainText('R$ 3.000,00');
    await expect(summary).toContainText('R$ 25,90');
    await expect(page.getByText('Almoço E2E')).toBeVisible();
    // Saldo = −1.000 + 3.000 − 25,90 = 1.974,10
    await expect(page.getByText('R$ 1.974,10')).toBeVisible();

    // Orçamento: 100,00 em "Alimentação fora" com 25,90 gastos.
    const budget = page.getByRole('region', { name: 'Orçamento do mês' });
    await budget.getByLabel('Adicionar orçamento').selectOption({ label: 'Alimentação fora' });
    await budget.getByRole('textbox', { name: /Limite mensal de Alimentação fora/ }).fill('100,00');
    await budget.getByRole('button', { name: 'Salvar limite' }).click();
    await expect(budget).toContainText('R$ 25,90 de R$ 100,00');
    await expect(budget).toContainText('Dentro do orçamento');

    // Corrigir o lançamento para 120,00 estoura o orçamento e preserva histórico.
    await page.getByRole('button', { name: 'Corrigir Almoço E2E' }).click();
    const fix = page.getByRole('form', { name: 'Corrigir Almoço E2E' });
    await fix.getByLabel('Valor (R$)').fill('120,00');
    await fix.getByRole('button', { name: 'Salvar correção' }).click();
    await expect(budget).toContainText('Orçamento estourado');
    await expect(budget).toContainText('R$ 120,00 de R$ 100,00');
    await expect(summary).toContainText('R$ 120,00');
    await expect(summary).not.toContainText('R$ 25,90');

    // Excluir a receita (com confirmação) tira do total, mas não do histórico.
    await page.getByRole('button', { name: 'Excluir Salário E2E' }).click();
    await page.getByRole('button', { name: 'Confirmar exclusão' }).click();
    await expect(page.getByText('Salário E2E')).toHaveCount(0);
    // Saldo = −1.000 − 120 = −1.120,00
    await expect(page.getByText('-R$ 1.120,00')).toBeVisible();

    await page.reload();
    await expect(page.getByText('Almoço E2E')).toBeVisible();
    await expect(page.getByText('Salário E2E')).toHaveCount(0);
    await expect(page.getByText('-R$ 1.120,00')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Orçamento do mês' })).toContainText(
      'Orçamento estourado',
    );
  });
});
