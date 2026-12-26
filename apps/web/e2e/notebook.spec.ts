import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Caderninho — treino e saúde', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('interpreta, confere, salva, não duplica e persiste após recarregar', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Caderno',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    // Saúde
    await page.goto('/saude');
    const health = page.getByRole('region', { name: 'Registrar do caderno' });
    await health
      .getByLabel('Anotações do caderno')
      .fill('Peso 72,5; Dormi 7h30; Água 2L; Humor 4/5\ncomi pizza demais');
    await health.getByRole('button', { name: 'Interpretar' }).click();
    await expect(health.getByText('Peso: 72,5 kg')).toBeVisible();
    await expect(health.getByText('Sono: 7h30')).toBeVisible();
    await expect(health.getByText('Água: 2 L')).toBeVisible();
    await expect(health.getByText('Humor: 8/10')).toBeVisible();
    await expect(health.getByText(/Convertido de 4\/5/)).toBeVisible();
    await expect(health.getByText('Não entendi (1)')).toBeVisible();
    await health.getByRole('button', { name: 'Salvar 4 registro(s)' }).click();
    await expect(health.getByText('Salvo.')).toHaveCount(4);

    // O mesmo texto de novo não duplica.
    await health.getByRole('button', { name: 'Interpretar' }).click();
    await health.getByRole('button', { name: /Salvar \d+ registro/ }).click();
    await expect(health.getByText('Já estava registrado; nada foi duplicado.')).toHaveCount(4);

    // Valor diferente no mesmo dia não é tratado como repetição: a troca é do usuário.
    await health.getByLabel('Anotações do caderno').fill('Peso 73');
    await health.getByRole('button', { name: 'Interpretar' }).click();
    await health.getByRole('button', { name: 'Salvar 1 registro(s)' }).click();
    await expect(
      health.getByText(/já existe um registro diferente nesse dia \(72,5 kg\)/),
    ).toBeVisible();
    await health.getByRole('button', { name: 'Substituir pelo valor do caderno' }).click();
    await expect(health.getByText('Salvo.')).toHaveCount(1);
    await health.getByLabel('Anotações do caderno').fill('Peso 72,5');
    await health.getByRole('button', { name: 'Interpretar' }).click();
    await health.getByRole('button', { name: 'Salvar 1 registro(s)' }).click();
    await health.getByRole('button', { name: 'Substituir pelo valor do caderno' }).click();
    await expect(health.getByText('Salvo.')).toHaveCount(1);

    // Resumo mostra valores legíveis e persiste.
    const healthPanel = page.getByRole('region', { name: 'Painel de saúde' });
    await expect(healthPanel).toContainText('72,5 kg');
    await expect(healthPanel).toContainText('Você registrou algo em 1 dos últimos 7 dias.');
    await expect(healthPanel).toContainText('tendência: registros insuficientes');
    await page.reload();
    await expect(page.getByRole('cell', { name: '72,5 kg' })).toBeVisible();
    await expect(page.getByRole('cell', { name: '7h30' })).toBeVisible();

    // Treino: musculação sem duração exige informar antes de salvar.
    await page.goto('/treinamento');
    const training = page.getByRole('region', { name: 'Registrar do caderno' });
    await training
      .getByLabel('Anotações do caderno')
      .fill('Supino 4x10 60kg, Remada 3x12 40kg\nCorrida 5km 30min');
    await training.getByRole('button', { name: 'Interpretar' }).click();
    await expect(training.getByText(/musculação · volume 3840 kg·rep/)).toBeVisible();
    await expect(training.getByText(/corrida · 30 min · 5 km/)).toBeVisible();
    await expect(training.getByRole('button', { name: 'Salvar 1 registro(s)' })).toBeVisible();
    await training.getByLabel('Duração (minutos)').fill('50');
    await expect(training.getByRole('button', { name: 'Salvar 2 registro(s)' })).toBeVisible();
    await training.getByRole('button', { name: 'Salvar 2 registro(s)' }).click();
    await expect(training.getByText('Salvo.')).toHaveCount(2);

    // Leitura incerta começa desmarcada e só entra depois da confirmação.
    await training.getByLabel('Anotações do caderno').fill('31/02 corrida 1000m 20min');
    await training.getByRole('button', { name: 'Interpretar' }).click();
    await expect(training.getByText(/corrida · 20 min · 1 km/)).toBeVisible();
    await expect(training.getByText(/A data "31\/02" não existe/)).toBeVisible();
    await expect(training.getByRole('button', { name: 'Salvar 0 registro(s)' })).toBeDisabled();
    await training.getByRole('checkbox').check();
    await expect(training.getByRole('button', { name: 'Salvar 1 registro(s)' })).toBeEnabled();
    const panel = page.getByRole('region', { name: 'Painel de treino' });
    await expect(panel).toContainText('2 sessão(ões)');
    await expect(panel).toContainText('Sequência');

    await page.reload();
    await expect(page.getByRole('region', { name: 'Painel de treino' })).toContainText(
      '2 sessão(ões)',
    );
  });

  test('bloco AEGIS-TREINO vindo da IA: confere avisos, salva e não duplica', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Treino IA',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });
    await page.goto('/treinamento');
    const training = page.getByRole('region', { name: 'Registrar do caderno' });
    await training.getByText('Tenho uma foto do caderno').click();
    await expect(
      training.getByRole('button', { name: 'Copiar instruções para a IA' }),
    ).toBeVisible();
    await training
      .getByLabel('Anotações do caderno')
      .fill(
        'AEGIS-TREINO\ndata: 16/12/2026\ntipo: Legs\nduracao: 01:30\n1. Abdutora: 45x8/9, 45x8\n2. Agachamento: 110x6, 114x4',
      );
    await training.getByRole('button', { name: 'Interpretar' }).click();
    await expect(training.getByText(/Legs · 1 h 30 min · volume 1836 kg·rep/)).toBeVisible();
    await expect(training.getByText(/45x8\/9/).first()).toBeVisible();
    await training.getByRole('button', { name: 'Salvar 1 registro(s)' }).click();
    await expect(training.getByText('Salvo.')).toHaveCount(1);
    await training.getByRole('button', { name: 'Interpretar' }).click();
    await training.getByRole('button', { name: /Salvar \d+ registro/ }).click();
    await expect(training.getByText('Já estava registrado; nada foi duplicado.')).toHaveCount(1);
  });
});
