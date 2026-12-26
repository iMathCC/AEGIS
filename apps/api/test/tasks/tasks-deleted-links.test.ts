import { beforeEach, describe, expect, it } from 'vitest';
import { all, executeSql } from '../db/helpers';
import { freshApi, type Send } from '../support/requests';

interface Task {
  id: string;
  title: string;
  status: string;
  version: number;
  projectId: string | null;
  milestoneId: string | null;
  dependencyState: string;
  blockerIds: string[];
}

const NOW = '2026-12-01T00:00:00.000Z';

describe('Vínculos com registros excluídos', () => {
  let send: Send;

  beforeEach(async () => {
    ({ send } = await freshApi());
  });

  async function newTask(json: Record<string, unknown>): Promise<Task> {
    const result = await send<Task>('POST', '/tasks', { json });
    expect(result.status).toBe(201);
    return result.data;
  }

  describe('dependência excluída', () => {
    let deleted: Task;
    let dependent: Task;
    let other: Task;

    beforeEach(async () => {
      deleted = await newTask({ title: 'Pré-requisito' });
      dependent = await newTask({ title: 'Dependente', dependencyIds: [deleted.id] });
      other = await newTask({ title: 'Sem relação' });
      const result = await send('DELETE', `/tasks/${deleted.id}`, { version: 1 });
      expect(result.status).toBe(200);
    });

    it('não impede criar, editar nem religar tarefas', async () => {
      const created = await send('POST', '/tasks', { json: { title: 'Nova' } });
      const edited = await send('PATCH', `/tasks/${other.id}`, {
        json: { title: 'Editada', version: 1 },
        version: 1,
      });
      const editedDependent = await send<Task>('PATCH', `/tasks/${dependent.id}`, {
        json: { title: 'Dependente editada', version: 1 },
        version: 1,
      });
      const relinked = await send('PUT', `/tasks/${dependent.id}/dependencies`, {
        json: { dependencyIds: [other.id], version: 2 },
        version: 2,
      });
      expect([created.status, edited.status, editedDependent.status, relinked.status]).toEqual([
        201, 200, 200, 200,
      ]);
      expect(editedDependent.data).toMatchObject({ dependencyState: 'none', blockerIds: [] });
    });

    it('preserva a ligação antiga no banco, inclusive ao trocar as dependências', async () => {
      const relinked = await send('PUT', `/tasks/${dependent.id}/dependencies`, {
        json: { dependencyIds: [other.id], version: 1 },
        version: 1,
      });
      expect(relinked.status).toBe(200);
      const links = await all<{ target: string }>(
        `SELECT depends_on_task_id AS target FROM task_dependencies WHERE task_id = '${dependent.id}'`,
      );
      expect(links.map((link) => link.target).sort()).toEqual([deleted.id, other.id].sort());
    });

    it('continua recusando dependência nova de tarefa excluída e ciclos', async () => {
      const toDeleted = await send('POST', '/tasks', {
        json: { title: 'Aponta para excluída', dependencyIds: [deleted.id] },
      });
      expect(toDeleted.status).toBe(400);
      const linked = await send('PUT', `/tasks/${other.id}/dependencies`, {
        json: { dependencyIds: [dependent.id], version: 1 },
        version: 1,
      });
      expect(linked.status).toBe(200);
      const cycle = await send('PUT', `/tasks/${dependent.id}/dependencies`, {
        json: { dependencyIds: [other.id], version: 1 },
        version: 1,
      });
      expect(cycle.status).toBeGreaterThanOrEqual(400);
      expect(cycle.message).toMatch(/ciclo/);
    });

    it('não conta como bloqueio nos painéis', async () => {
      await send('DELETE', `/tasks/${other.id}`, { version: 1 });
      const execution = await send<{ nextAction: { taskId?: string } | null }>(
        'GET',
        '/execution/dashboard',
      );
      expect(JSON.stringify(execution.data.nextAction)).toContain(dependent.id);

      const next = await send('GET', '/intelligence/next-actions');
      expect(next.status).toBe(200);
      expect(JSON.stringify(next.data)).toContain(dependent.id);
      expect(JSON.stringify(next.data)).not.toContain('dependências não resolvidas');
    });
  });

  describe('projeto excluído', () => {
    it('mantém a tarefa editável, com projeto e marco intactos', async () => {
      const project = await send<{ id: string }>('POST', '/projects', {
        json: { title: 'Projeto', milestones: [{ title: 'Marco', position: 0 }] },
      });
      const detail = await send<{ milestones: { id: string }[] }>(
        'GET',
        `/projects/${project.data.id}`,
      );
      const milestoneId = detail.data.milestones[0]?.id;
      const task = await newTask({ title: 'Tarefa', projectId: project.data.id, milestoneId });
      const free = await newTask({ title: 'Livre' });
      expect((await send('DELETE', `/projects/${project.data.id}`, { version: 1 })).status).toBe(
        200,
      );

      // O formulário reenvia o mesmo projeto: valor igual não é mudança.
      const edited = await send<Task>('PATCH', `/tasks/${task.id}`, {
        json: { title: 'Editada', projectId: project.data.id, version: 1 },
        version: 1,
      });
      expect(edited.status).toBe(200);
      expect(edited.data).toMatchObject({ projectId: project.data.id, milestoneId });

      const linkNew = await send('PATCH', `/tasks/${free.id}`, {
        json: { projectId: project.data.id, version: 1 },
        version: 1,
      });
      expect(linkNew.status).toBe(404);

      const unlinked = await send<Task>('PATCH', `/tasks/${task.id}`, {
        json: { projectId: null, milestoneId: null, version: 2 },
        version: 2,
      });
      expect(unlinked.status).toBe(200);
      expect(unlinked.data.projectId).toBeNull();
    });

    it('trocar só o projeto ainda exige que o marco pertença ao novo', async () => {
      const first = await send<{ id: string }>('POST', '/projects', {
        json: { title: 'Um', milestones: [{ title: 'Marco', position: 0 }] },
      });
      const second = await send<{ id: string }>('POST', '/projects', { json: { title: 'Dois' } });
      const detail = await send<{ milestones: { id: string }[] }>(
        'GET',
        `/projects/${first.data.id}`,
      );
      const task = await newTask({
        title: 'Tarefa',
        projectId: first.data.id,
        milestoneId: detail.data.milestones[0]?.id,
      });
      const moved = await send('PATCH', `/tasks/${task.id}`, {
        json: { projectId: second.data.id, version: 1 },
        version: 1,
      });
      expect(moved.status).toBe(404);
    });
  });

  it('a segunda página respeita filtros e exclusão com o mesmo created_at', async () => {
    const id = (kind: number, index: number) =>
      `0193a4d${kind}-0000-7000-8000-${String(index).padStart(12, '0')}`;
    for (let index = 0; index < 6; index += 1) {
      const deletedAt = index === 1 ? `'${NOW}'` : 'NULL';
      await executeSql(
        `INSERT INTO tasks (id,title,status,priority,source_id,version,created_at,updated_at,deleted_at)
         VALUES ('${id(0, index)}','t${index}','${index % 2 ? 'todo' : 'cancelled'}','medium','src_manual',1,'${NOW}','${NOW}',${deletedAt});`,
      );
      await executeSql(
        `INSERT INTO projects (id,title,status,priority,source_id,version,created_at,updated_at,deleted_at)
         VALUES ('${id(1, index)}','p${index}','${index % 2 ? 'active' : 'paused'}','medium','src_manual',1,'${NOW}','${NOW}',${deletedAt});`,
      );
    }
    for (const path of ['/tasks?status=todo', '/projects?status=active']) {
      const first = await send<{ title: string }[]>('GET', `${path}&limit=1`);
      const second = await send<{ title: string }[]>(
        'GET',
        `${path}&limit=50&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
      );
      expect(first.data.map((item) => item.title.slice(1))).toEqual(['5']);
      expect(second.data.map((item) => item.title.slice(1))).toEqual(['3']);
    }
  });

  it('repetir uma exclusão com a mesma chave devolve a resposta original', async () => {
    const task = await newTask({ title: 'Excluir' });
    const project = await send<{ id: string }>('POST', '/projects', { json: { title: 'Excluir' } });
    const session = await send<{ id: string }>('POST', '/studies/sessions', {
      json: {
        topic: 'Sintético',
        startedAt: '2026-12-10T12:00:00.000Z',
        timezone: 'America/Sao_Paulo',
        durationMinutes: 30,
      },
    });
    const paths = [
      `/tasks/${task.id}`,
      `/projects/${project.data.id}`,
      `/studies/sessions/${session.data.id}`,
    ];
    for (const [index, path] of paths.entries()) {
      const key = `repeticao-de-exclusao-${index}`;
      const original = await send('DELETE', path, { version: 1, key });
      const repeated = await send('DELETE', path, { version: 1, key });
      expect([path, original.status]).toEqual([path, 200]);
      expect([path, repeated.status, repeated.data]).toEqual([path, 200, original.data]);
      // Outra chave é outra tentativa: o registro já não existe.
      expect((await send('DELETE', path, { version: 1 })).status).toBeGreaterThanOrEqual(400);
    }
  });

  it('repetir uma correção de observação com a mesma chave devolve a resposta original', async () => {
    const created = await send<{ id: string }>('POST', '/observations', {
      json: {
        kind: 'executed',
        title: 'Observação sintética',
        observedAt: '2026-12-10T12:00:00.000Z',
        timezone: 'America/Sao_Paulo',
      },
    });
    expect(created.status).toBe(201);
    const key = 'repeticao-de-correcao-0001';
    const correct = () =>
      send<{ id: string }>('POST', `/observations/${created.data.id}/correct`, {
        json: { title: 'Corrigida' },
        version: 1,
        key,
      });
    const original = await correct();
    const repeated = await correct();
    expect(original.status).toBe(200);
    expect([repeated.status, repeated.data?.id]).toEqual([200, original.data.id]);
  });
});
