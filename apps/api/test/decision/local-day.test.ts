import { beforeEach, describe, expect, it } from 'vitest';
import { executeSql } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

/** Conta em America/Sao_Paulo (UTC-3): 21:00 locais já são 00:00 UTC do dia seguinte. */
const CASES = [
  ['virada de mês', '2026-11-30', '2026-12-01'],
  ['virada de ano', '2025-12-31', '2026-01-01'],
] as const;

describe.each(CASES)('dia no fuso da conta: %s', (_name, last, first) => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  const completedOn = async (day: string) => {
    const result = await send<{ facts: { tasksCompleted: number } }>(
      'GET',
      `/intelligence/life-dashboard?from=${day}&to=${day}`,
    );
    expect(result.status).toBe(200);
    return result.data.facts.tasksCompleted;
  };

  it.each([
    ['20:59', `${last}T23:59:59.999Z`, 1, 0],
    ['21:00', `${first}T00:00:00.000Z`, 1, 0],
    ['23:59', `${first}T02:59:59.999Z`, 1, 0],
    ['00:00', `${first}T03:00:00.000Z`, 0, 1],
  ])('conclusão às %s', async (_time, instant, onLast, onFirst) => {
    const common = `'medium','src_manual',1,'2025-06-01T00:00:00.000Z','${instant}','${instant}'`;
    await executeSql(
      `INSERT INTO tasks (id,title,status,priority,source_id,version,created_at,updated_at,completed_at)
       VALUES ('0193a4d0-0000-7000-8000-000000000001','Sintética','completed',${common});`,
    );
    await executeSql(
      `INSERT INTO projects (id,title,status,priority,source_id,version,created_at,updated_at,completed_at)
       VALUES ('0193a4d1-0000-7000-8000-000000000001','Sintético','completed',${common});`,
    );
    expect([await completedOn(last), await completedOn(first)]).toEqual([onLast, onFirst]);

    // A revisão do mês atribui a mesma conclusão ao mesmo dia.
    const month = await send<{ goals: { completed: number; advanced: number } }>(
      'GET',
      `/intelligence/performance?from=${last.slice(0, 8)}01&to=${last}`,
    );
    expect(month.status).toBe(200);
    expect(month.data.goals).toMatchObject({ completed: onLast, advanced: onLast });
  });
});
