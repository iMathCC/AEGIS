import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

test.describe('Leitura — estante, progresso e notas', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('adiciona livro, registra leitura, vê progresso, anota, conclui e persiste', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Leitura',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    await page.goto('/leitura');
    await expect(page.getByText('Sua estante está vazia')).toBeVisible();
    await page.getByRole('button', { name: 'Adicionar à estante' }).click();
    const add = page.getByRole('form', { name: 'Adicionar material' });
    await add.getByLabel('Título').fill('Livro E2E');
    await add.getByLabel('Autor (opcional)').fill('Autora Teste');
    await add.getByLabel('Total de páginas (opcional)').fill('200');
    await add.getByRole('button', { name: 'Salvar material' }).click();
    await expect(page.getByRole('heading', { name: 'Livro E2E' })).toBeVisible();

    const log = page.getByRole('form', { name: 'Registrar leitura' });
    // Sem páginas nem minutos: recusa e explica.
    await log.getByRole('button', { name: 'Registrar' }).click();
    await expect(log.getByRole('status')).toContainText('Informe as páginas lidas ou os minutos');
    await log.getByLabel('Páginas lidas').fill('50');
    await log.getByLabel('Minutos').fill('60');
    await log.getByRole('button', { name: 'Registrar' }).click();
    await expect(log.getByRole('status')).toContainText('Leitura registrada');

    const card = page.getByRole('listitem').filter({ hasText: 'Livro E2E' });
    await expect(card).toContainText('50 de 200 páginas · 25%');
    await expect(card).toContainText('1 sessão(ões)');
    await expect(card.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');

    // Anotação
    await card.getByRole('button', { name: 'Anotar' }).click();
    await card.getByLabel('Conteúdo da nota').fill('Ideia central do capítulo 1');
    await card.getByRole('button', { name: 'Salvar nota' }).click();
    await expect(card).toContainText('Aprendizado: Ideia central do capítulo 1');

    // Completa as páginas: sugere concluir.
    await log.getByLabel('Páginas lidas').fill('150');
    await log.getByLabel('Minutos').fill('');
    await log.getByRole('button', { name: 'Registrar' }).click();
    await expect(card).toContainText('200 de 200 páginas · 100%');
    await card.getByRole('button', { name: 'Marcar como concluído' }).click();
    await expect(card).toContainText('Concluído');

    await page.reload();
    const again = page.getByRole('listitem').filter({ hasText: 'Livro E2E' });
    await expect(again).toContainText('200 de 200 páginas · 100%');
    await expect(again).toContainText('Concluído');
    await expect(again).toContainText('Ideia central do capítulo 1');
  });
});
