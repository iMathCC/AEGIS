import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('D37 observações pessoais (ambiente isolado)', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'CDP virtual authenticator só no Chromium.',
  );
  test('registra, consulta, corrige, persiste e mostra inferência/lacunas', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'D37 Usuario',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey D37',
    });

    await page.goto('/observacoes');
    await expect(
      page.getByRole('heading', { name: 'Registrar fatos, resultados e inferências' }),
    ).toBeVisible();

    // Registrar observação executada
    await page.getByLabel('Tipo de observação').selectOption('executed');
    await page.getByLabel('Título').fill('Sessão de foco');
    await page.getByLabel('Data local').fill('2026-11-10');
    await page.getByLabel('Hora local').fill('09:00');
    await page.getByLabel('Valor numérico (opcional)').fill('45');
    await page.getByLabel('Unidade (opcional)').fill('min');
    await page.getByRole('button', { name: 'Registrar observação' }).click();
    await expect(page.getByText('Observação registrada com proveniência')).toBeVisible();
    await page.getByLabel('De', { exact: true }).fill('2026-11-10');
    await page.getByLabel('Até', { exact: true }).fill('2026-11-27');
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(page.getByText('Sessão de foco')).toBeVisible();

    // Registrar inferência (deve exigir confidence)
    await page.getByLabel('Tipo de observação').selectOption('inference');
    await page.getByLabel('Título').fill('Possível melhora de foco');
    await page.getByLabel('Data local').fill('2026-11-11');
    await page.getByLabel('Hora local').fill('10:00');
    await page.getByLabel('Confidence 0-1 (obrigatório para inferência)').fill('0.6');
    await page.getByRole('button', { name: 'Registrar observação' }).click();
    await expect(page.getByText('Possível melhora de foco')).toBeVisible();
    await expect(page.getByText(/inferência/i).first()).toBeVisible();

    // Corrigir observação
    await page.getByRole('button', { name: 'Corrigir' }).first().click();
    await page.getByLabel('Título').fill('Sessão de foco corrigida');
    await page.getByRole('button', { name: 'Salvar correção' }).click();
    await expect(page.getByText('Sessão de foco corrigida')).toBeVisible();

    // Persistência após reload
    await page.reload();
    await page.getByLabel('De', { exact: true }).fill('2026-11-10');
    await page.getByLabel('Até', { exact: true }).fill('2026-11-27');
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(page.getByText('Sessão de foco corrigida')).toBeVisible();
    await expect(page.getByText('Possível melhora de foco')).toBeVisible();

    // Indicadores: sem zero fictício / limitações
    await page.getByLabel('De', { exact: true }).fill('2026-11-10');
    await page.getByLabel('Até', { exact: true }).fill('2026-11-12');
    await page.getByRole('button', { name: 'Atualizar' }).click();
    await expect(page.getByText(/zero fictício/i)).toBeVisible();
    await expect(page.getByText(/Ausência explícita/i)).toBeVisible();
  });
});
