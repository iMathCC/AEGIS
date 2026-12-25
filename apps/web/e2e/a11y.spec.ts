import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

const PAGES = ['/hoje', '/carreira', '/leitura', '/financas', '/saude', '/treinamento', '/revisao'];

test.describe('Acessibilidade das telas das áreas da vida (axe, WCAG A e AA)', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('sem violações axe nem rolagem horizontal em 360 e 1280 px, claro e escuro', async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E A11y',
      timezone: 'America/Sao_Paulo',
      passkeyName: 'Passkey E2E',
    });

    // Uma oportunidade para que a lista (e não só o estado vazio) seja verificada.
    await page.goto('/carreira');
    await page.getByRole('button', { name: 'Nova oportunidade' }).click();
    const form = page.getByRole('form', { name: 'Oportunidade' });
    await form.getByLabel('Empresa').fill('Acme A11y');
    await form.getByLabel('Cargo').fill('Engenheira');
    await form.getByRole('button', { name: 'Salvar oportunidade' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: 'Acme A11y' })).toBeVisible();

    const problems: string[] = [];
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const width of [360, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        for (const path of PAGES) {
          await page.goto(path);
          await expect(page.locator('main h1, main h2').first()).toBeVisible();
          await page.waitForLoadState('networkidle');
          // Transições de cor em andamento (troca de tema) distorcem o contraste calculado pelo axe;
          // a CSP bloqueia estilo inline, então espera as animações CSS terminarem.
          await page.waitForFunction(() => document.getAnimations().length === 0);
          const result = await new AxeBuilder({ page })
            .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
            .analyze();
          for (const violation of result.violations) {
            problems.push(
              `${scheme} ${width}px ${path}: ${violation.id} (${violation.impact}) em ${violation.nodes.length} nó(s): ${violation.nodes[0]?.target.join(' ')} | ${violation.nodes[0]?.any[0]?.message ?? ''} | ${(violation.nodes[0]?.html ?? '').slice(0, 140)}`,
            );
          }
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth,
          );
          if (overflow > 1)
            problems.push(`${scheme} ${width}px ${path}: rolagem horizontal ${overflow}px`);
        }
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
});
