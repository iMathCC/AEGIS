import { beforeEach, describe, expect, it } from 'vitest';
import { all, executeSql } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

const AT = '2026-06-01T12:00:00.000Z';
/** Mais novas que as demais: ocupam a janela das tarefas mais recentes. */
const recent = (count: number, status: string) => `
  WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${count})
  INSERT INTO tasks (id,title,status,priority,source_id,version,created_at,updated_at,completed_at)
  SELECT 'recente-' || i, 'Sintética', '${status}', 'low', 'src_manual', 1, '${AT}',
    '2026-07-01T12:00:00.000Z', '2026-07-01T12:00:00.000Z' FROM n;`;
const task = (id: string, status: string, extra = 'NULL') => `
  INSERT INTO tasks (id,title,status,priority,source_id,version,created_at,updated_at,due_date,completed_at)
  VALUES ('${id}','Sintética','${status}','high','src_manual',1,'${AT}','${AT}',${extra},
    ${status === 'completed' ? `'${AT}'` : 'NULL'});`;

describe('evidências de decisão e adaptação', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  const dashboard = async () => {
    const result = await send<{
      alerts: { type: string }[];
      nextAction: { id: string; title: string };
      longitudinalIndicators: { direction: string; confidence: number | null }[];
    }>('GET', '/intelligence/life-dashboard');
    expect(result.status).toBe(200);
    return result.data;
  };

  it('tarefa aberta antiga e dependência concluída contam, mesmo com muitas tarefas recentes', async () => {
    await executeSql(task('antiga', 'todo'));
    await executeSql(task('dependencia', 'completed'));
    await executeSql(
      `INSERT INTO task_dependencies (task_id, depends_on_task_id, created_at) VALUES ('antiga','dependencia','${AT}');`,
    );
    await executeSql(recent(1100, 'completed'));
    expect((await dashboard()).nextAction).toMatchObject({
      id: 'task:antiga',
      title: 'Sintética',
    });
  });

  it('dependência aberta continua bloqueando', async () => {
    await executeSql(task('presa', 'todo'));
    await executeSql(task('dependencia', 'blocked'));
    await executeSql(
      `INSERT INTO task_dependencies (task_id, depends_on_task_id, created_at) VALUES ('presa','dependencia','${AT}');`,
    );
    expect((await dashboard()).nextAction.id).not.toBe('task:presa');
  });

  it('só dependência ainda aberta entra no alerta de dependências acumuladas', async () => {
    await executeSql(task('base', 'completed'));
    for (let index = 0; index < 5; index += 1) {
      await executeSql(task(`tarefa-${index}`, 'todo'));
      await executeSql(
        `INSERT INTO task_dependencies (task_id, depends_on_task_id, created_at) VALUES ('tarefa-${index}','base','${AT}');`,
      );
    }
    const accumulated = async () =>
      (await dashboard()).alerts.some((alert) => alert.type === 'TASK_BLOCKED_ACCUMULATION');
    expect(await accumulated()).toBe(false);
    await executeSql(`UPDATE tasks SET status = 'todo', completed_at = NULL WHERE id = 'base';`);
    expect(await accumulated()).toBe(true);
  });

  it('tendência suprimida não exibe confiança', async () => {
    await send('POST', '/life/training/sessions', {
      json: {
        activityType: 'corrida',
        date: new Date().toISOString().slice(0, 10),
        durationMinutes: 30,
      },
    });
    const suppressed = (await dashboard()).longitudinalIndicators.filter(
      (item) => item.direction === 'unknown',
    );
    expect(suppressed.length).toBeGreaterThan(0);
    expect(suppressed.every((item) => item.confidence === null)).toBe(true);
  });

  it('acompanhamento compara as tarefas atrasadas de antes e de depois da decisão', async () => {
    for (const id of ['a', 'b', 'c']) await executeSql(task(id, 'todo', "'2026-06-02'"));
    const proposals = await send<{ id: string; kind: string }[]>('GET', '/adaptation/proposals');
    const proposal = proposals.data.find((item) => item.kind === 'execution');
    const decided = await send('POST', '/adaptation/decisions', {
      json: { proposalId: proposal?.id, action: 'accept', version: 1 },
    });
    expect(decided.status, decided.message).toBe(201);
    const outcome = async () => {
      const history = await send<{ outcome: { status: string; observedChange: string } }[]>(
        'GET',
        '/adaptation/history',
      );
      return history.data[0]?.outcome;
    };
    expect(await outcome()).toMatchObject({ status: 'unchanged' });
    await all("UPDATE tasks SET due_date = NULL WHERE id IN ('a','b','c')");
    expect(await outcome()).toMatchObject({
      status: 'improved',
      observedChange: 'Tarefas atrasadas diminuiu: 3 → 0 (delta -3).',
    });
    // Decisões antigas não guardaram o número: seguem sem comparação.
    await all(
      `UPDATE adaptation_decisions SET proposal_snapshot_json = json_set(proposal_snapshot_json, '$.evidence', json('[]'))`,
    );
    expect(await outcome()).toMatchObject({ status: 'insufficient_data' });
  });
});
