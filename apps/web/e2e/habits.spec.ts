import { expect, test } from '@playwright/test';
import { d1Json, openNewAccount, resetIsolatedBrowserEnv } from './helpers/browser-env';

test('hábitos: cria, marca no Hoje, persiste, vê a nota do mês e corrige', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await resetIsolatedBrowserEnv();
  await openNewAccount(context, page, {
    displayName: 'Usuário E2E Hábitos',
    timezone: 'America/Sao_Paulo',
    passkeyName: 'Passkey E2E',
  });

  // Sem hábitos, o Hoje leva à revisão do mês.
  await page.goto('/');
  const today = page.locator('section[aria-labelledby="habits-today-title"]');
  await today.getByRole('link', { name: 'Revisão do mês' }).click();
  await expect(page).toHaveURL(/\/revisao\/mes$/);

  const form = page.getByRole('form', { name: 'Novo hábito' });
  for (const [name, weight] of [
    ['Leitura', '1'],
    ['Inglês', '2'],
  ] as const) {
    await form.getByLabel('Nome').fill(name);
    await form.getByLabel('O que conta como feito').fill('10 minutos');
    await form.getByLabel('Peso na nota').selectOption(weight);
    await form.getByRole('button', { name: 'Adicionar hábito' }).click();
    await expect(page.getByRole('button', { name: `Editar ${name}` })).toBeVisible();
  }

  // Um toque marca; a marcação sobrevive ao recarregar.
  await page.goto('/');
  await today.getByRole('button', { name: 'Marcar Leitura' }).click();
  await expect(today.getByText('1 de 2')).toBeVisible();
  await page.reload();
  await expect(today.getByRole('button', { name: 'Feito: Leitura. Desfazer' })).toBeVisible();

  // Falta com peso 2 contra um feito com peso 1: 10 × 1/3.
  await today.getByRole('link', { name: 'Ver o mês' }).click();
  const correction = page.locator('section[aria-labelledby="habit-correction-title"]');
  await correction.getByRole('combobox').selectOption({ label: 'Inglês' });
  await page.getByRole('button', { name: 'Faltei', exact: true }).click();
  await expect(page.getByText('Situação: Falta.')).toBeVisible();
  await expect(page.getByText('3,3', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fiz', exact: true }).click();
  await expect(page.getByText('Situação: Feito.')).toBeVisible();

  const logs = d1Json<{ state: string; version: number }>(
    'SELECT state, version FROM habit_logs ORDER BY version',
  );
  expect(logs).toEqual([
    { state: 'done', version: 1 },
    { state: 'done', version: 2 },
  ]);

  // Uma sessão de treino marca o hábito ligado a treino e entra na meta do mês.
  await page.getByRole('button', { name: 'Configurar hábitos e metas' }).click();
  await form.getByLabel('Nome').fill('Treino');
  await form.getByLabel('Marcar sozinho com').selectOption('training');
  await form.getByRole('button', { name: 'Adicionar hábito' }).click();
  await expect(page.getByText('marca com qualquer treino')).toBeVisible();
  const target = page.getByRole('form', { name: 'Meta do mês' });
  await target.getByRole('combobox').selectOption('training:lower');
  await target.getByLabel('Dias no mês').fill('8');
  await target.getByRole('button', { name: 'Definir meta' }).click();
  await expect(page.getByText('0 dias de 8 dias')).toBeVisible();
  const status = await page.evaluate(async () => {
    const csrf = (await (await fetch('/api/v1/auth/csrf')).json()).data.csrfToken as string;
    const today = (await (await fetch('/api/v1/habits/today')).json()).data.today as string;
    const response = await fetch('/api/v1/life/training/sessions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ activityType: 'Legs', date: today, durationMinutes: 50 }),
    });
    return response.status;
  });
  expect(status).toBe(201);
  await page.reload();
  await expect(page.getByText('1 dia de 8 dias')).toBeVisible();
  await page.goto('/');
  await expect(today.getByText('Marcado pelo registro de hoje')).toBeVisible();

  // Prova de resultado aparece no ano.
  await today.getByRole('link', { name: 'Ver o mês' }).click();
  const proof = page.getByRole('form', { name: 'Nova prova de resultado' });
  await proof.getByLabel('Resultado').fill('Teste de nível: B2');
  await page.getByRole('button', { name: 'Registrar resultado' }).click();
  await expect(page.getByRole('button', { name: 'Remover: Teste de nível: B2' })).toBeVisible();
  const tabs = page.getByRole('navigation', { name: 'Período da revisão' });
  await tabs.getByRole('link', { name: 'Ano' }).click();
  await expect(page.getByText(/Teste de nível: B2 \(/)).toBeVisible();
  await page.getByLabel('Meta do ano').fill('30');
  await page.getByRole('button', { name: 'Dividir por trimestre' }).click();
  await page.getByRole('button', { name: 'Salvar cotas' }).click();
  // Trimestres já encerrados não recebem cota: o último sempre está aberto.
  await expect(page.getByText(/^\d+ de 8$/).last()).toBeVisible();

  // As abas ligam a revisão do mês à da semana.
  await tabs.getByRole('link', { name: 'Semana' }).click();
  await expect(page.getByRole('heading', { name: 'Revisão semanal', level: 2 })).toBeVisible();
});
