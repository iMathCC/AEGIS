import { beforeEach, describe, expect, it } from 'vitest';
import { all } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

type Goal = Record<string, unknown> & { id: string; version: number };

describe('situação da meta: resposta, banco e auditoria', () => {
  let send: Send;
  let goal: Goal;

  beforeEach(async () => {
    ({ send } = await freshApi());
    goal = (
      await send<Goal>('POST', '/goals', {
        json: {
          areaKey: 'career',
          title: 'Meta sintética',
          status: 'active',
          priority: 3,
          manualProgress: 50,
        },
      })
    ).data;
    const milestone = await send('POST', `/goals/${goal.id}/milestones`, {
      json: { title: 'Marco sintético' },
    });
    expect(milestone.status).toBe(201);
  });

  /** Executa a mudança e exige o mesmo estado nas três fontes. */
  async function change(
    method: 'POST' | 'PATCH',
    path: string,
    json: Record<string, unknown> = {},
  ): Promise<Goal> {
    const result = await send<Goal>(method, `/goals/${goal.id}${path}`, {
      json,
      version: goal.version,
    });
    expect([path, result.status, result.message]).toEqual([path, 200, undefined]);
    goal = result.data;

    const [row] = await all<Record<string, unknown>>(
      `SELECT status, achieved_at AS achievedAt, archived_at AS archivedAt, version FROM goals WHERE id = '${goal.id}'`,
    );
    const [audit] = await all<{ after: string }>(
      `SELECT after_json AS after FROM audit_log WHERE entity_type = 'goal' AND entity_id = '${goal.id}' ORDER BY id DESC LIMIT 1`,
    );
    expect(goal).toMatchObject(row ?? {});
    expect(JSON.parse(audit?.after ?? '{}')).toMatchObject(row ?? {});

    // O que a API acabou de responder é o que ela devolve ao recarregar.
    const reloaded = await send<Goal[]>('GET', '/goals?includeArchived=true');
    expect(goal).toEqual(reloaded.data.find((item) => item.id === goal.id));
    return goal;
  }

  it('arquivar uma meta concluída preserva a conclusão', async () => {
    const completed = await change('POST', '/complete');
    const archived = await change('POST', '/archive');
    expect(archived).toMatchObject({ status: 'achieved', achievedAt: completed.achievedAt });
    expect(archived.archivedAt).not.toBeNull();
  });

  it('reabrir uma meta arquivada tira do arquivo', async () => {
    await change('POST', '/archive');
    expect(await change('POST', '/reopen')).toMatchObject({
      status: 'active',
      achievedAt: null,
      archivedAt: null,
    });
    const visible = await send<Goal[]>('GET', '/goals');
    expect(visible.data.map((item) => item.id)).toContain(goal.id);
  });

  it('concluir uma meta arquivada não a desarquiva', async () => {
    const archived = await change('POST', '/archive');
    expect(await change('POST', '/complete')).toMatchObject({
      status: 'achieved',
      archivedAt: archived.archivedAt,
    });
  });

  it('editar e atualizar o progresso respondem o estado gravado', async () => {
    await change('PATCH', '', { title: 'Meta editada' });
    await change('POST', '/progress', { manualProgress: 70 });
  });
});
