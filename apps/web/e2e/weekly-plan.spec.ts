import { expect, test, type Page } from '@playwright/test';
import {
  d1Json,
  enableVirtualAuthenticator,
  resetIsolatedBrowserEnv,
  setupAccountThroughUi,
} from './helpers/browser-env';

const TIMEZONE = 'America/Sao_Paulo';

function sqlString(value: string): string {
  return value.replace(/'/gu, "''");
}

async function createTask(page: Page, title: string, priority: string): Promise<void> {
  await page.goto('/');
  const form = page.getByRole('form', { name: 'Registrar tarefa rápida' });
  await form.getByLabel('Título da tarefa').fill(title);
  await form.getByLabel('Prioridade declarada').selectOption(priority);
  await form.getByRole('button', { name: 'Registrar tarefa' }).click();
  await expect(page.getByText('Tarefa registrada com a data local da conta.')).toBeVisible();
}

test.describe('Plano semanal — validação E2E do ciclo planejar → executar → revisar', () => {
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Autenticador virtual WebAuthn via CDP existe apenas no Chromium.',
  );

  test('planeja a semana, persiste, acompanha a execução e aparece na revisão', async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, {
      displayName: 'Usuário E2E Semana',
      timezone: TIMEZONE,
      passkeyName: 'Passkey E2E',
    });

    const stamp = Date.now();
    const titles = Array.from({ length: 6 }, (_, i) => `Semana E2E ${i + 1} ${stamp}`);
    const priorities = ['critical', 'high', 'medium', 'low', 'low', 'low'];
    for (const [index, title] of titles.entries()) {
      await createTask(page, title, priorities[index] ?? 'low');
    }

    // Sem plano: o Cockpit orienta a planejar e não mostra progresso.
    await page.goto('/');
    const card = page.locator('section[aria-labelledby="weekly-priorities-title"]');
    await expect(card.getByText('Nenhum plano para esta semana')).toBeVisible();
    await expect(card).not.toContainText('%');
    await card.getByRole('link', { name: 'Planejar a semana' }).click();
    await expect(page).toHaveURL(/\/planejamento\/semana$/);
    await expect(
      page.getByRole('heading', { name: /^Semana de \d{4}-\d{2}-\d{2} a / }),
    ).toBeVisible();

    // Candidatas: a crítica vem primeiro, com motivo explícito.
    const candidates = page.locator('section[aria-labelledby="week-candidates"]');
    await expect(candidates.getByText(titles[0] ?? '')).toBeVisible();
    await expect(candidates.getByText(/Prioridade critical/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Salvar plano da semana' })).toBeDisabled();

    // Escolher 5 (limite) e conferir que a 6ª não pode entrar.
    for (const title of titles.slice(0, 5)) {
      await page.getByRole('button', { name: `Adicionar ${title}` }).click();
    }
    await expect(
      page.getByRole('heading', { name: /Prioridades escolhidas \(5\/5\)/ }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: `Adicionar ${titles[5] ?? ''}` })).toBeDisabled();

    // Remover uma, reordenar e registrar a intenção.
    await page.getByRole('button', { name: `Remover ${titles[4] ?? ''}` }).click();
    await expect(
      page.getByRole('heading', { name: /Prioridades escolhidas \(4\/5\)/ }),
    ).toBeVisible();
    await page.getByRole('button', { name: `Subir ${titles[1] ?? ''}` }).click();
    await page.getByLabel('Intenção da semana (opcional)').fill('Foco em entregar o essencial');
    await page.getByRole('button', { name: 'Salvar plano da semana' }).click();
    await expect(page.getByText('Plano da semana salvo.')).toBeVisible();

    // Persistência real no D1: ordem, instantâneo do título, versão e auditoria.
    const plan = d1Json<{ id: string; version: number; intention: string | null }>(
      'SELECT id, version, intention FROM weekly_plans;',
    );
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ version: 1, intention: 'Foco em entregar o essencial' });
    const items = d1Json<{ position: number; task_title: string }>(
      `SELECT position, task_title FROM weekly_plan_items WHERE plan_id = '${plan[0]?.id ?? ''}' ORDER BY position;`,
    );
    expect(items.map((i) => i.task_title)).toEqual([titles[1], titles[0], titles[2], titles[3]]);
    expect(
      d1Json<{ c: number }>(
        "SELECT COUNT(*) AS c FROM audit_log WHERE entity_type = 'weekly_plan' AND action = 'create';",
      )[0]?.c,
    ).toBe(1);

    // Recarregar: o plano permanece e o botão volta a ficar sem alteração pendente.
    await page.reload();
    await expect(
      page.getByRole('heading', { name: /Prioridades escolhidas \(4\/5\)/ }),
    ).toBeVisible();
    await expect(page.getByLabel('Intenção da semana (opcional)')).toHaveValue(
      'Foco em entregar o essencial',
    );
    await expect(page.getByRole('button', { name: 'Salvar alterações' })).toBeDisabled();

    // Cockpit passa a mostrar as prioridades, todas em aberto.
    await page.goto('/');
    await expect(card.getByText(titles[1] ?? '')).toBeVisible();
    await expect(card.getByText('0 de 4 concluídas')).toBeVisible();

    // Executar: concluir uma tarefa do plano pela interface de tarefas.
    const target = titles[1] ?? '';
    const taskId = d1Json<{ id: string }>(
      `SELECT id FROM tasks WHERE title = '${sqlString(target)}';`,
    )[0]?.id;
    expect(taskId).toBeTruthy();
    await page.goto(`/tarefas?taskId=${taskId}`);
    const detail = page.getByRole('complementary', { name: 'Detalhe da tarefa' });
    await detail.getByRole('button', { name: 'Iniciar tarefa' }).click();
    await expect(page.getByText('Tarefa atualizada.', { exact: true })).toBeVisible();
    await detail.getByRole('button', { name: 'Concluir tarefa' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Tarefa concluída.' })).toBeVisible();

    // O progresso é derivado: 1 de 4 e 25%, sem nada gravado no plano.
    await page.goto('/');
    await expect(card.getByText('1 de 4 concluídas')).toBeVisible();
    await expect(card.getByText(/25% das válidas/)).toBeVisible();
    expect(d1Json<{ version: number }>('SELECT version FROM weekly_plans;')[0]?.version).toBe(1);

    // Revisar: a revisão semanal mostra o mesmo plano e progresso.
    await page.goto('/revisao');
    const reviewCard = page.locator('section[aria-labelledby="weekly-priorities-title"]');
    await expect(reviewCard.getByText(titles[1] ?? '')).toBeVisible();
    await expect(reviewCard.getByText('1 de 4 concluídas')).toBeVisible();
    await expect(reviewCard.getByRole('link', { name: 'Ajustar plano' })).toHaveCount(0);

    // Editar o plano depois de concluir: a tarefa concluída permanece e a versão sobe.
    await page.goto('/planejamento/semana');
    await page.getByRole('button', { name: `Remover ${titles[3] ?? ''}` }).click();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByText('Plano da semana salvo.')).toBeVisible();
    expect(d1Json<{ version: number }>('SELECT version FROM weekly_plans;')[0]?.version).toBe(2);
    expect(d1Json<{ c: number }>('SELECT COUNT(*) AS c FROM weekly_plan_items;')[0]?.c).toBe(3);

    // Semana anterior: somente leitura, sem controles de edição.
    await page.getByRole('button', { name: 'Semana anterior' }).click();
    await expect(page.getByText(/Semana encerrada: somente leitura/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Salvar/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Adicionar / })).toHaveCount(0);
  });

  test('conflito de versão: edição concorrente exige recarregar', async ({ page, context }) => {
    test.setTimeout(240_000);
    await resetIsolatedBrowserEnv();
    await enableVirtualAuthenticator(context, page);
    await setupAccountThroughUi(page, { displayName: 'Usuário E2E Conflito', timezone: TIMEZONE });
    const titleA = `Conflito A ${Date.now()}`;
    const titleB = `Conflito B ${Date.now()}`;
    await createTask(page, titleA, 'high');
    await createTask(page, titleB, 'high');

    await page.goto('/planejamento/semana');
    await page.getByRole('button', { name: `Adicionar ${titleA}` }).click();
    await page.getByRole('button', { name: 'Salvar plano da semana' }).click();
    await expect(page.getByText('Plano da semana salvo.')).toBeVisible();

    // Outra "aba" altera o plano diretamente no D1 (simula edição concorrente).
    d1Json<unknown>('UPDATE weekly_plans SET version = version + 1 WHERE 1 = 1;');

    await page.getByRole('button', { name: `Adicionar ${titleB}` }).click();
    await page.getByRole('button', { name: 'Salvar alterações' }).click();
    await expect(page.getByRole('alert')).toContainText('O plano mudou em outro lugar');
    expect(d1Json<{ c: number }>('SELECT COUNT(*) AS c FROM weekly_plan_items;')[0]?.c).toBe(1);
  });
});
