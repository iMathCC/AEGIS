import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { DESTINATIONS, NAVIGATION_ITEMS } from '../src/lib/navigation';
import {
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

/** Todas as telas, lidas das rotas e da navegação: uma tela nova entra aqui sozinha. */
const routes = readFileSync(resolve(process.cwd(), 'apps/web/src/app/routes.tsx'), 'utf8');
const PAGES = [
  ...new Set([
    ...[...routes.matchAll(/path="(\/[^":]*)"/g)].map((match) => match[1] ?? '/'),
    ...NAVIGATION_ITEMS.map((item) => item.path),
    ...DESTINATIONS.map((destination) => destination.path),
  ]),
  '/endereco-inexistente',
];

/** Registros sintéticos, para verificar listas, gráficos e avisos, e não só os estados vazios. */
async function seedRecords(page: Page): Promise<void> {
  const failures = await page.evaluate(async () => {
    const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).data.csrfToken as string;
    const failed: string[] = [];
    const post = async (path: string, json: object, method = 'POST'): Promise<{ id: string }> => {
      const response = await fetch(`/api/v1${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(json),
      });
      const body = await response.json();
      if (!response.ok) failed.push(`${path}: ${response.status} ${body.error?.message}`);
      return body.data ?? { id: '' };
    };
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

    await post('/goals', { areaKey: 'career', title: 'Meta sintética', targetDate: day(-30) });
    const project = await post('/projects', { title: 'Projeto sintético', status: 'active' });
    for (let index = 0; index < 6; index += 1)
      await post('/tasks', {
        title: `Tarefa sintética ${index}`,
        dueDate: day(index - 2),
        projectId: project.id,
      });
    for (const name of ['Leitura', 'Estudo', 'Inglês', 'Treino'])
      await post('/habits', { name, minimum: '10 minutos', weight: 2, restDays: [0] });
    const put = (path: string, json: object) => post(path, json, 'PUT');
    const month = day(0).slice(0, 7);
    const quarter = `${month.slice(0, 4)}-T${Math.ceil(Number(month.slice(5)) / 3)}`;
    const habit = await post('/habits', { name: 'Projeto', auto: { kind: 'training' } });
    await post('/progress/evidence', { habitId: habit.id, date: day(0), text: 'Nota 8,5' });
    await put(`/progress/reviews/${month}`, { worked: 'Rotina', hindered: '', change: 'Dormir' });
    const target = { period: month, target: 20 };
    await put('/progress/targets', { ...target, kind: 'training', ref: 'cardio' });
    await put('/progress/targets', { ...target, kind: 'study', ref: '', target: 6000 });
    await put('/progress/targets', { kind: 'books', period: quarter, ref: '', target: 8 });
    const account = await post('/life/finance/accounts', { name: 'Conta', type: 'checking' });
    const book = await post('/life/reading/materials', { title: 'Livro sintético' });
    for (let ago = 0; ago < 6; ago += 1) {
      const date = day(ago);
      await post('/studies/sessions', {
        topic: `Tópico ${ago}`,
        startedAt: `${date}T10:00:00.000Z`,
        timezone: 'UTC',
        durationMinutes: 30 + ago,
      });
      await post('/life/training/sessions', { activityType: 'corrida', date, durationMinutes: 30 });
      await post('/life/time/entries', { date, durationMinutes: 30 });
      await post('/life/reading/sessions', { materialId: book.id, date, minutes: 20 });
      await post('/life/finance/transactions', {
        accountId: account.id,
        date,
        amountCents: 1000,
        description: 'Compra',
        kind: 'expense',
      });
    }
    return failed;
  });
  expect(failures).toEqual([]);
}

/** Soma os saltos de conteúdo (CLS) desde a abertura da página, sem interação. */
async function trackLayoutShift(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as unknown as { layoutShift: number };
    target.layoutShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        target.layoutShift += (entry as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

async function problemsAt(page: Page, path: string): Promise<string[]> {
  // Transições de cor em andamento (troca de tema) distorcem o contraste calculado pelo axe;
  // a CSP bloqueia estilo inline, então espera as animações CSS terminarem.
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const problems = result.violations.map(
    (violation) =>
      `${path}: ${violation.id} (${violation.impact}) em ${violation.nodes.length} nó(s): ${violation.nodes[0]?.target.join(' ')} | ${violation.nodes[0]?.any[0]?.message ?? ''} | ${(violation.nodes[0]?.html ?? '').slice(0, 140)}`,
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  if (overflow > 1) problems.push(`${path}: rolagem horizontal ${overflow}px`);
  const shift = await page.evaluate(
    () => (window as unknown as { layoutShift: number }).layoutShift,
  );
  // 0,1 é o limite de "bom" das Core Web Vitals.
  if (shift > 0.1) problems.push(`${path}: o conteúdo salta ao carregar (${shift.toFixed(2)})`);
  return problems;
}

test.describe('Acessibilidade de todas as telas (axe, WCAG A e AA)', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  for (const scheme of ['light', 'dark'] as const)
    for (const width of [360, 1280])
      test(`sem violação, rolagem horizontal ou salto: ${scheme}, ${width} px`, async ({
        page,
        context,
      }) => {
        test.setTimeout(300_000);
        await resetIsolatedBrowserEnv();
        await trackLayoutShift(page);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await expect(page.locator('h1').first()).toBeVisible();
        const problems = await problemsAt(page, '(acesso)');

        // O helper confere o botão de sair, que no celular fica dentro do menu.
        await page.setViewportSize({ width: 1280, height: 800 });
        await enableVirtualAuthenticator(context, page);
        await setupAccountThroughUi(page, {
          displayName: 'Usuário E2E A11y',
          timezone: 'America/Sao_Paulo',
          passkeyName: 'Passkey E2E',
        });
        await seedRecords(page);
        await page.setViewportSize({ width, height: 800 });

        for (const path of PAGES) {
          await page.goto(path);
          await expect(page.locator('main').locator('h1, h2, h3').first()).toBeVisible();
          await page.waitForLoadState('networkidle');
          problems.push(...(await problemsAt(page, path)));
        }
        expect(problems, problems.join('\n')).toEqual([]);
      });
});
