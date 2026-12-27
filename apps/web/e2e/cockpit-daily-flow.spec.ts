import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  d1Json,
  enableVirtualAuthenticator,
  localDateFor,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';
import { injectApiFault } from './helpers/fault-injection';

const TIMEZONE = 'America/Sao_Paulo';
const EVIDENCE_DIR = 'test-results/cockpit-evidence';

function formattedTodayPt(timezone: string): string {
  const value = new Intl.DateTimeFormat('pt-BR', {
    timeZone: timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());
  return value.charAt(0).toUpperCase() + value.slice(1);
}

async function activateServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.active?.state === 'activated') return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('Service worker não ativou.');
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

function rowCount(table: string, where = '1 = 1'): number {
  const rows = d1Json<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table} WHERE ${where};`);
  return Number(rows[0]?.c ?? 0);
}

test.describe('Cockpit — validação E2E do ciclo diário', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('fluxo diário completo com persistência real no D1 isolado', async ({ page, context }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Cockpit',
      timezone: TIMEZONE,
      passkeyName: 'Passkey E2E',
    });

    const today = localDateFor(TIMEZONE);
    const taskTitle = `Tarefa E2E Cockpit ${Date.now()}`;
    const observationTitle = `Observação E2E vinculada ${Date.now()}`;

    // 3-4. Cockpit, visão diária e data local da conta.
    await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
    await expect(page.getByText(/Cockpit pessoal/)).toBeVisible();
    await expect(
      page.getByText(new RegExp(`${formattedTodayPt(TIMEZONE)}.*fuso ${TIMEZONE}`)),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Agora: próxima ação recomendada' }),
    ).toBeVisible();
    // Atenção e Semana em um olhar: sem plano, a semana pede planejamento (com atalho).
    const attention = page.getByRole('region', { name: 'Atenção' });
    await expect(attention.getByText('Semana sem plano')).toBeVisible();
    await expect(attention.getByRole('link', { name: 'Planejar a semana' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Semana em um olhar' })).toBeVisible();
    await expect(page.getByText('Nenhuma tarefa registrada')).toBeVisible();
    // As observações ficam no fim da tela e só são consultadas ao se aproximar.
    await page.getByText(/Observações registradas hoje/).scrollIntoViewIfNeeded();
    await expect(page.getByText(/Nenhuma observação registrada hoje/)).toBeVisible();
    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await expect(taskForm.getByLabel('Prazo local')).toHaveValue(today);

    // 5. Criar tarefa para hoje.
    await taskForm.getByLabel('Título da tarefa').fill(taskTitle);
    await taskForm.getByLabel('Prioridade declarada').selectOption('high');
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();

    // 6. Aparição na faixa correta.
    const dueToday = page.locator('section[aria-labelledby="bucket-due-today"]');
    await expect(dueToday.getByText(taskTitle)).toBeVisible();
    const taskRows = d1Json<{ id: string; status: string; due_date: string; version: number }>(
      `SELECT id, status, due_date, version FROM tasks WHERE title = '${taskTitle.replace(/'/gu, "''")}';`,
    );
    expect(taskRows).toHaveLength(1);
    expect(taskRows[0]).toMatchObject({ status: 'todo', due_date: today, version: 1 });
    const taskId = taskRows[0]?.id ?? '';
    expect(taskId).not.toBe('');

    // 7. Abrir detalhes da tarefa.
    await dueToday.getByRole('link', { name: /Abrir tarefa/ }).click();
    await expect(page).toHaveURL(new RegExp(`/tarefas\\?taskId=${taskId}`));
    const detail = page.getByRole('complementary', { name: 'Detalhe da tarefa' });
    await expect(detail.getByRole('heading', { name: taskTitle })).toBeVisible();
    await expect(detail.getByText(/A fazer/)).toBeVisible();

    // 8. Iniciar a tarefa.
    await detail.getByRole('button', { name: 'Iniciar tarefa' }).click();
    await expect(page.getByText('Tarefa atualizada.', { exact: true })).toBeVisible();
    await expect(detail.getByText(/Em andamento/)).toBeVisible();
    expect(
      d1Json<{ status: string; version: number }>(
        `SELECT status, version FROM tasks WHERE id = '${taskId}';`,
      )[0],
    ).toMatchObject({ status: 'in_progress', version: 2 });

    // 9. Concluir a tarefa.
    await detail.getByRole('button', { name: 'Concluir tarefa' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Tarefa concluída.' })).toBeVisible();
    await expect(detail.getByText(/Concluída/)).toBeVisible();
    const completedRow = d1Json<{ status: string; completed_at: string | null; version: number }>(
      `SELECT status, completed_at, version FROM tasks WHERE id = '${taskId}';`,
    )[0];
    expect(completedRow).toMatchObject({ status: 'completed', version: 3 });
    expect(completedRow?.completed_at).not.toBeNull();

    // 10. Atualização da execução ao voltar ao Cockpit por navegação.
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Hoje', exact: true })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Tarefas concluídas hoje (1)' })).toBeVisible();
    const completedCard = page
      .locator('section[aria-labelledby="today-execution-title"]')
      .locator('div')
      .filter({ hasText: 'Tarefas concluídas hoje' });
    await expect(completedCard.getByText(taskTitle).first()).toBeVisible();
    await expect(dueToday.getByText(taskTitle)).toHaveCount(0);
    const completedIndicator = page
      .locator('section[aria-labelledby="day-indicators-title"] li')
      .filter({ has: page.getByText('Concluídas hoje', { exact: true }) });
    await expect(completedIndicator.locator('.tabular-nums')).toHaveText('1');

    // 11. Registrar observação vinculada à tarefa concluída.
    const observationForm = page.getByRole('form', { name: 'Registrar observação rápida' });
    await observationForm
      .getByLabel('Tarefa relacionada (opcional)')
      .selectOption({ label: taskTitle });
    await observationForm.getByLabel('Título do registro').fill(observationTitle);
    await observationForm
      .getByLabel('Detalhe ou evidência (opcional)')
      .fill('Registro criado após a conclusão da tarefa no fluxo E2E.');
    await observationForm.getByRole('button', { name: 'Registrar observação' }).click();
    await expect(
      page.getByText('Observação registrada com a data local da conta. O Cockpit foi atualizado.'),
    ).toBeVisible();

    // 12. Aparição no histórico do Cockpit e persistência após reload.
    const observationsSection = page.locator('section[aria-labelledby="today-capture-title"]');
    await expect(observationsSection.getByText(observationTitle)).toBeVisible();
    await expect(observationsSection.getByText(`tarefa: ${taskTitle}`)).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tarefas concluídas hoje (1)' })).toBeVisible();
    await page.getByText(/Observações registradas hoje/).scrollIntoViewIfNeeded();
    await expect(observationsSection.getByText(observationTitle)).toBeVisible();
    await expect(observationsSection.getByText(`tarefa: ${taskTitle}`)).toBeVisible();

    // Histórico completo de observações.
    await observationsSection.getByRole('link', { name: 'Abrir histórico', exact: true }).click();
    await expect(page).toHaveURL(/\/observacoes$/);
    await expect(
      page.getByRole('heading', { name: 'Registrar fatos, resultados e inferências' }),
    ).toBeVisible();
    await expect(page.getByText(observationTitle)).toBeVisible();
    await expect(page.getByText(`tarefa ${taskId}`)).toBeVisible();

    // 13. Abrir a revisão diária.
    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Hoje', exact: true })
      .click();
    await page.getByRole('link', { name: 'Encerrar o dia' }).click();
    await expect(page).toHaveURL(/\/revisao-diaria$/);
    await expect(page.getByRole('heading', { name: 'Revisão diária', level: 2 })).toBeVisible();
    await expect(
      page.locator('section[aria-labelledby="daily-Executado"]').getByText(taskTitle),
    ).toBeVisible();
    await expect(
      page.locator('section[aria-labelledby="daily-Planejado-ou-relevante-hoje"]'),
    ).not.toContainText(taskTitle);

    // 14. Encerrar o dia com reflexão local.
    const reflection = page.getByLabel('O que aprendi ou quero ajustar? (opcional)');
    await reflection.fill('Reflexão E2E do dia concluída no navegador.');
    await page.getByRole('button', { name: 'Salvar rascunho local' }).click();
    await expect(page.getByText(/rascunho local salvo/)).toBeVisible();
    await page.reload();
    await expect(reflection).toHaveValue('Reflexão E2E do dia concluída no navegador.');
    await expect(page.getByText(/rascunho local salvo/)).toHaveCount(0);

    // 15. Retornar ao Cockpit e verificar consistência final.
    await page.getByRole('link', { name: 'Voltar ao Cockpit' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Tarefas concluídas hoje (1)' })).toBeVisible();
    await expect(page.getByText(taskTitle).first()).toBeVisible();
    await page.getByText(/Observações registradas hoje/).scrollIntoViewIfNeeded();
    await expect(observationsSection.getByText(observationTitle)).toBeVisible();
    await expect(dueToday.getByText(taskTitle)).toHaveCount(0);
    await expect(completedIndicator.locator('.tabular-nums')).toHaveText('1');
    expect(rowCount('tasks', `id = '${taskId}' AND status = 'completed'`)).toBe(1);
    expect(
      rowCount('personal_observations', `title = '${observationTitle.replace(/'/gu, "''")}'`),
    ).toBe(1);
    expect(
      rowCount(
        'personal_observations',
        `related_task_id = '${taskId}' AND title = '${observationTitle.replace(/'/gu, "''")}'`,
      ),
    ).toBe(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(1);

    mkdirSync(EVIDENCE_DIR, { recursive: true });
    await page.screenshot({
      path: join(EVIDENCE_DIR, 'cockpit-desktop-final.png'),
      fullPage: true,
    });
  });

  test('estados vazios, validação, erro de API, recuperação e prevenção de duplicidade', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Erros',
      timezone: TIMEZONE,
      passkeyName: 'Passkey Erros',
    });

    // Estado vazio do histórico de observações.
    await page.goto('/observacoes');
    await expect(
      page.getByRole('heading', { name: 'Nenhuma observação no filtro atual' }),
    ).toBeVisible();
    await page.goto('/');

    // Validação compreensível: título só com espaços não cria registro.
    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await taskForm.getByLabel('Título da tarefa').fill('   ');
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByRole('alert')).toContainText('Tarefa não registrada');
    await expect(taskForm.getByLabel('Título da tarefa')).toHaveValue('   ');
    expect(rowCount('tasks')).toBe(0);

    // Falha de API no POST: feedback de erro, rascunho preservado e retry sem duplicar.
    const failingTask = `Tarefa recuperada de erro ${Date.now()}`;
    await injectApiFault(page, '**/api/v1/tasks', {
      status: 503,
      body: {
        error: { code: 'SERVICE_UNAVAILABLE', message: 'Falha simulada ao registrar tarefa.' },
      },
    });
    await taskForm.getByLabel('Título da tarefa').fill(failingTask);
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByRole('alert')).toContainText('Falha simulada ao registrar tarefa.');
    await expect(taskForm.getByLabel('Título da tarefa')).toHaveValue(failingTask);
    expect(rowCount('tasks')).toBe(0);
    await page.unroute('**/api/v1/tasks');

    // Duplo clique durante requisição lenta: apenas um POST e um registro.
    let taskPosts = 0;
    await page.route('**/api/v1/tasks', async (route) => {
      if (route.request().method() === 'POST') {
        taskPosts += 1;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      await route.continue();
    });
    const submitTask = taskForm.getByRole('button', { name: 'Registrar tarefa' });
    await submitTask.click();
    await expect(submitTask).toBeDisabled();
    await submitTask.click({ force: true }).catch(() => undefined);
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();
    await expect(submitTask).toBeEnabled();
    expect(taskPosts).toBe(1);
    expect(rowCount('tasks', `title = '${failingTask}'`)).toBe(1);
    await page.unroute('**/api/v1/tasks');

    // Erro de API ao carregar tarefas: painel de erro com retry recupera o Cockpit.
    const faultRoute = '**/api/v1/tasks**';
    await page.route(faultRoute, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === 'GET' && url.pathname === '/api/v1/tasks') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'INTERNAL_ERROR', message: 'Falha simulada ao carregar tarefas.' },
          }),
        });
        return;
      }
      await route.continue();
    });
    await page.goto('/');
    const tasksError = page.getByRole('alert').filter({ hasText: 'Tarefas indisponíveis' });
    await expect(tasksError).toBeVisible();
    await expect(tasksError).toContainText('Falha simulada ao carregar tarefas.');
    await expect(
      page.getByRole('heading', { name: 'Agora: próxima ação recomendada' }),
    ).toBeVisible();
    await page.unroute(faultRoute);
    await tasksError.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(tasksError).toBeHidden();
    await expect(
      page.locator('section[aria-labelledby="bucket-due-today"]').getByText(failingTask),
    ).toBeVisible();

    // Duplo clique na observação: idempotência + botão desabilitado impedem duplicidade.
    let observationPosts = 0;
    await page.route('**/api/v1/observations', async (route) => {
      if (route.request().method() === 'POST') {
        observationPosts += 1;
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      await route.continue();
    });
    const observationForm = page.getByRole('form', { name: 'Registrar observação rápida' });
    const observationTitle = `Observação sem duplicar ${Date.now()}`;
    await observationForm.getByLabel('Título do registro').fill(observationTitle);
    const submitObservation = observationForm.getByRole('button', {
      name: 'Registrar observação',
    });
    await submitObservation.click();
    await expect(submitObservation).toBeDisabled();
    await submitObservation.click({ force: true }).catch(() => undefined);
    await expect(
      page.getByText('Observação registrada com a data local da conta. O Cockpit foi atualizado.'),
    ).toBeVisible();
    expect(observationPosts).toBe(1);
    expect(rowCount('personal_observations', `title = '${observationTitle}'`)).toBe(1);
    await page.unroute('**/api/v1/observations');
  });

  test('navegação por teclado, foco visível, rótulos e semântica', async ({ page, context }) => {
    test.setTimeout(180_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Teclado',
      timezone: TIMEZONE,
      passkeyName: 'Passkey Teclado',
    });

    // Skip link é o primeiro foco e fica visível no foco.
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Ir para o conteúdo' });
    await expect(skipLink).toBeFocused();
    await expect(skipLink).toBeVisible();
    const outline = await skipLink.evaluate((element) => {
      const style = getComputedStyle(element);
      return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth };
    });
    expect(outline.outlineStyle).not.toBe('none');
    expect(Number.parseFloat(outline.outlineWidth)).toBeGreaterThanOrEqual(2);

    // Todos os campos visíveis do Cockpit têm rótulo acessível.
    const unlabeled = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          'main input, main select, main textarea, main button',
        ),
      )
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && !element.hasAttribute('disabled');
        })
        .filter((element) => {
          const aria = element.getAttribute('aria-label')?.trim() ?? '';
          const labelledBy = element.getAttribute('aria-labelledby');
          const text = element.textContent?.trim() ?? '';
          if (element instanceof HTMLInputElement) {
            const type = element.type;
            if (type === 'hidden' || type === 'submit') return false;
          }
          if (
            element instanceof HTMLInputElement ||
            element instanceof HTMLSelectElement ||
            element instanceof HTMLTextAreaElement
          ) {
            const labels =
              'labels' in element && element.labels !== null ? Array.from(element.labels) : [];
            const labelText = labels
              .map((label) => label.textContent?.trim() ?? '')
              .join(' ')
              .trim();
            return aria === '' && labelText === '' && labelledBy === null;
          }
          return aria === '' && text === '' && labelledBy === null;
        })
        .map((element) => element.outerHTML.slice(0, 160)),
    );
    expect(unlabeled).toEqual([]);

    // Botões visíveis têm alvo mínimo de 44 px e nome acessível.
    const smallButtons = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('main button'))
        .filter((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })
        .filter((button) => button.getBoundingClientRect().height < 44)
        .map(
          (button) =>
            button.textContent?.trim() ?? button.getAttribute('aria-label') ?? '<sem nome>',
        ),
    );
    expect(smallButtons).toEqual([]);

    // Criar tarefa usando apenas teclado (Enter no campo).
    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    const titleInput = taskForm.getByLabel('Título da tarefa');
    await titleInput.focus();
    await page.keyboard.type('Tarefa criada por teclado');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();
    await expect(
      page
        .locator('section[aria-labelledby="bucket-due-today"]')
        .getByText('Tarefa criada por teclado'),
    ).toBeVisible();

    // Drawer mobile: abre com teclado, prende foco, fecha com Escape e restaura foco.
    await page.setViewportSize({ width: 390, height: 844 });
    const menuButton = page.getByRole('button', { name: 'Abrir navegação' });
    await expect(menuButton).toBeVisible();
    await menuButton.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Navegação' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Hoje', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(menuButton).toBeFocused();
  });

  test('responsividade do Cockpit em 360x800, 390x844, 768x1024, 1280x800, 1440x900 e 1920x1080', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Responsivo',
      timezone: TIMEZONE,
      passkeyName: 'Passkey Responsivo',
    });

    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await taskForm.getByLabel('Título da tarefa').fill('Tarefa responsiva');
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();
    mkdirSync(EVIDENCE_DIR, { recursive: true });

    const viewports = [
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ];

    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ }),
      ).toBeVisible();
      await expect(
        page.locator('section[aria-labelledby="bucket-due-today"]').getByText('Tarefa responsiva'),
      ).toBeVisible();

      const horizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(
        horizontalOverflow,
        `${viewport.width}x${viewport.height} não deve ter overflow`,
      ).toBeLessThanOrEqual(1);

      const clipped = await page.evaluate(() => {
        const width = window.innerWidth;
        return Array.from(
          document.querySelectorAll<HTMLElement>(
            'main button, main input, main select, main textarea, main a, header button',
          ),
        )
          .filter((element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return (
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              rect.width > 0 &&
              rect.height > 0
            );
          })
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.left < -1 || rect.right > width + 1;
          })
          .map((element) => `${element.tagName}:${element.textContent?.trim().slice(0, 40) ?? ''}`);
      });
      expect(clipped, `${viewport.width}x${viewport.height} sem controles cortados`).toEqual([]);

      const smallButtons = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLButtonElement>('main button, header button'))
          .filter((button) => {
            const rect = button.getBoundingClientRect();
            return (
              rect.width > 0 && rect.height > 0 && button.getAttribute('aria-hidden') !== 'true'
            );
          })
          .filter((button) => button.getBoundingClientRect().height < 44)
          .map(
            (button) =>
              button.textContent?.trim() ?? button.getAttribute('aria-label') ?? '<sem nome>',
          ),
      );
      expect(smallButtons, `${viewport.width}x${viewport.height} botões com alvo >= 44px`).toEqual(
        [],
      );

      const mobileMenuVisible = await page
        .getByRole('button', { name: 'Abrir navegação' })
        .isVisible();
      expect(mobileMenuVisible).toBe(viewport.width < 1024);
      const sidebarLink = page.locator('aside').getByRole('link', { name: 'Hoje', exact: true });
      expect(await sidebarLink.isVisible()).toBe(viewport.width >= 1024);

      await page.screenshot({
        path: join(EVIDENCE_DIR, `cockpit-${viewport.width}x${viewport.height}.png`),
        fullPage: true,
      });

      // Telas do fluxo diário também não podem criar overflow horizontal no viewport.
      const dailyScreens = [
        { path: '/revisao-diaria', ready: page.locator('#daily-review-title') },
        {
          path: '/observacoes',
          ready: page.getByRole('heading', {
            name: 'Registrar fatos, resultados e inferências',
          }),
        },
        { path: '/tarefas', ready: page.getByRole('heading', { name: 'Tarefas', level: 2 }) },
      ];
      for (const screen of dailyScreens) {
        await page.goto(screen.path);
        await expect(screen.ready).toBeVisible();
        await page.waitForLoadState('networkidle');
        const screenOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(
          screenOverflow,
          `${screen.path} em ${viewport.width}x${viewport.height} sem overflow`,
        ).toBeLessThanOrEqual(1);
      }
    }
  });

  test('PWA autenticado: precache, offline seguro e ausência de cache de API privada', async ({
    page,
    context,
  }) => {
    test.setTimeout(200_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E PWA',
      timezone: TIMEZONE,
      passkeyName: 'Passkey PWA',
    });

    const taskTitle = `Tarefa PWA ${Date.now()}`;
    const taskForm = page.getByRole('form', { name: 'Registrar tarefa rápida' });
    await taskForm.getByLabel('Título da tarefa').fill(taskTitle);
    await taskForm.getByRole('button', { name: 'Registrar tarefa' }).click();
    await expect(
      page.locator('section[aria-labelledby="bucket-due-today"]').getByText(taskTitle),
    ).toBeVisible();

    await activateServiceWorker(page);
    await expect(page.getByText(taskTitle).first()).toBeVisible();

    const cacheNames = await page.evaluate(async () => await caches.keys());
    expect(cacheNames.some((name) => name.startsWith('workbox-precache-v2-'))).toBe(true);
    expect(cacheNames.some((name) => name.startsWith('api-'))).toBe(false);
    const cachedApiRequests = await page.evaluate(async () => {
      const requests: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          if (new URL(request.url).pathname.startsWith('/api/')) requests.push(request.url);
        }
      }
      return requests;
    });
    expect(cachedApiRequests).toEqual([]);

    // Offline: shell abre, API indisponível exibe erro explícito e nenhum dado é apresentado como atual.
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Não foi possível iniciar' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
    await expect(page.getByText(taskTitle)).toHaveCount(0);
    await expect(page.getByText(/dados atualizados às/iu)).toHaveCount(0);

    // Voltando online, a sessão continua válida e o dado real reaparece.
    await context.setOffline(false);
    await page.getByRole('button', { name: 'Tentar novamente' }).click();
    await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
    await expect(
      page.locator('section[aria-labelledby="bucket-due-today"]').getByText(taskTitle),
    ).toBeVisible();
  });
});
