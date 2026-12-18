import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyExecutionSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean };
}

interface TaskDto {
  id: string;
  title: string;
  description: string | null;
  projectId: string | null;
  projectTitle: string | null;
  milestoneId: string | null;
  milestoneTitle: string | null;
  goalId: string | null;
  status: string;
  priority: string;
  dueDate: string | null;
  estimateMinutes: number | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  overdue: boolean;
  dependencyState: string;
  blockerIds: string[];
  executable: boolean;
  reason: string;
}

interface TaskDetailDto extends TaskDto {
  dependencies: Array<{
    id: string;
    taskId: string;
    dependsOnTaskId: string;
    dependsOnTitle: string;
    dependsOnStatus: string;
    createdAt: string;
  }>;
  dependents: Array<{ id: string; title: string; status: string }>;
}

interface ProjectFixture {
  id: string;
  title: string;
  milestoneId: string;
  milestoneTitle: string;
}

const UUID_INEZISTENTE = '0193a4d0-0000-7000-8000-0000000000ff';
const PASSADO = '2020-01-01';
const FUTURO = '2999-12-31';

function expectErroDoCliente(status: number): void {
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
}

describe('API de Tarefas da Entrega 14', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyExecutionSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function createGoal(key: string): Promise<{ id: string }> {
    const response = await client.request('/goals', {
      method: 'POST',
      headers: { 'Idempotency-Key': `objetivo-tarefa-${key}` },
      json: { areaKey: 'career', title: `Objetivo de teste ${key}`, status: 'active', priority: 3 },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data;
  }

  async function createProjectWithMilestone(key: string): Promise<ProjectFixture> {
    const title = `Projeto de teste para tarefas ${key}`;
    const milestoneTitle = `Marco de teste para tarefas ${key}`;
    const response = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': `projeto-tarefa-${key}` },
      json: {
        title,
        status: 'active',
        milestones: [{ title: milestoneTitle, position: 0 }],
      },
    });
    expect(response.status).toBe(201);
    const criado = (await bodyOf<Envelope<{ id: string }>>(response)).data;
    const detalheResponse = await client.request(`/projects/${criado.id}`);
    expect(detalheResponse.status).toBe(200);
    const project = (
      await bodyOf<Envelope<{ id: string; milestones: Array<{ id: string }> }>>(detalheResponse)
    ).data;
    const milestone = project.milestones[0];
    if (milestone === undefined) throw new Error('Projeto criado sem marco inicial.');
    return { id: project.id, title, milestoneId: milestone.id, milestoneTitle };
  }

  async function createTask(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<TaskDto> {
    const response = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': `tarefa-${key}` },
      json: { title: `Tarefa de teste ${key}`, ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<TaskDto>>(response)).data;
  }

  async function getTaskDetail(id: string): Promise<TaskDetailDto> {
    const response = await client.request(`/tasks/${id}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<TaskDetailDto>>(response)).data;
  }

  async function setDependencies(
    id: string,
    version: number,
    dependencyIds: string[],
    key: string,
  ): Promise<Response> {
    return client.request(`/tasks/${id}/dependencies`, {
      method: 'PUT',
      headers: {
        'Idempotency-Key': `dependencias-${key}`,
        'If-Match': `"${version}"`,
      },
      json: { dependencyIds, version },
    });
  }

  it('rejeita acesso sem sessão, CSRF ausente/inválido e entradas malformadas', async () => {
    const anonimo = await newClient();
    expect((await anonimo.request('/tasks')).status).toBe(401);
    expect(
      (
        await anonimo.request('/tasks', {
          method: 'POST',
          headers: { 'Idempotency-Key': 'anonima' },
          json: { title: 'Tarefa anônima' },
        })
      ).status,
    ).toBe(401);

    const semCsrf = await client.request('/tasks', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Idempotency-Key': 'sem-csrf' },
      json: { title: 'Tarefa sem CSRF' },
    });
    expect(semCsrf.status).toBe(403);

    const csrfInvalido = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'csrf-invalido', 'X-CSRF-Token': 'token-forjado' },
      json: { title: 'Tarefa com CSRF inválido' },
    });
    expect(csrfInvalido.status).toBe(403);

    const jsonMalformado = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'json-malformado' },
      body: '{"title":',
    });
    expect(jsonMalformado.status).toBe(400);

    const campoDesconhecido = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'campo-extra' },
      json: { title: 'Tarefa com campo extra', campoNaoContratado: 1 },
    });
    expect(campoDesconhecido.status).toBe(400);

    const situacaoInvalida = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'situacao-invalida' },
      json: { title: 'Tarefa com situação inválida', status: 'doing' },
    });
    expect(situacaoInvalida.status).toBe(400);

    const prioridadeInvalida = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'prioridade-invalida' },
      json: { title: 'Tarefa com prioridade inválida', priority: 'urgent' },
    });
    expect(prioridadeInvalida.status).toBe(400);

    const dataImpossivel = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'data-impossivel' },
      json: { title: 'Tarefa com data impossível', dueDate: '2026-02-30' },
    });
    expect(dataImpossivel.status).toBe(400);

    const estimativaInvalida = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'estimativa-invalida' },
      json: { title: 'Tarefa com estimativa inválida', estimateMinutes: -1 },
    });
    expect(estimativaInvalida.status).toBe(400);

    expect((await client.request('/tasks?limit=201')).status).toBe(400);
    expect((await client.request('/tasks?status=done')).status).toBe(400);
    expect((await client.request('/tasks?cursor=task:curto')).status).toBe(400);
    expect((await client.request('/tasks?dueBefore=2026-02-30')).status).toBe(400);
    expect((await client.request(`/tasks/${UUID_INEZISTENTE}`)).status).toBe(404);
    expect(await all<{ id: string }>('SELECT id FROM tasks')).toEqual([]);
  });

  it('cria tarefa com vínculos, proveniência, auditoria atômica e idempotência', async () => {
    const goal = await createGoal('proveniencia');
    const project = await createProjectWithMilestone('proveniencia');
    const json = {
      title: 'Tarefa com origem manual',
      description: 'Descrição de teste',
      projectId: project.id,
      milestoneId: project.milestoneId,
      goalId: goal.id,
      status: 'todo',
      priority: 'high',
      dueDate: FUTURO,
      estimateMinutes: 30,
    };
    const response = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-tarefa' },
      json,
    });
    expect(response.status).toBe(201);
    const original = await bodyOf<Envelope<TaskDto>>(response.clone());
    const criada = original.data;
    expect(criada).toMatchObject({
      title: 'Tarefa com origem manual',
      description: 'Descrição de teste',
      projectId: project.id,
      milestoneId: project.milestoneId,
      goalId: goal.id,
      status: 'todo',
      priority: 'high',
      dueDate: FUTURO,
      estimateMinutes: 30,
      version: 1,
      overdue: false,
      dependencyState: 'none',
      blockerIds: [],
      executable: true,
    });
    expect(criada.reason).toBe('Sem dependências pendentes.');
    expect(criada.completedAt).toBeNull();
    expect(response.headers.get('x-request-id')).toBeTruthy();

    const detalhe = await getTaskDetail(criada.id);
    expect(detalhe.projectTitle).toBe(project.title);
    expect(detalhe.milestoneTitle).toBe(project.milestoneTitle);

    const stored = await all<{ source_id: string; version: number; op_id: string }>(
      'SELECT source_id, version, created_operation_id AS op_id FROM tasks WHERE id = ?',
      criada.id,
    );
    expect(stored).toEqual([{ source_id: 'src_manual', version: 1, op_id: expect.any(String) }]);
    expect(stored[0]?.op_id).toMatch(/^[A-Za-z0-9_-]+$/);

    const auditorias = await all<{ action: string; request_id: string }>(
      "SELECT action, request_id FROM audit_log WHERE entity_type = 'task' ORDER BY id",
    );
    expect(auditorias).toEqual([
      { action: 'create', request_id: response.headers.get('x-request-id') },
    ]);

    const replay = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-tarefa' },
      json,
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await bodyOf<Envelope<TaskDto>>(replay)).toEqual(original);

    const conflito = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-tarefa' },
      json: { title: 'Tarefa com conteúdo diferente' },
    });
    expect(conflito.status).toBe(409);

    const projetoInexistente = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'tarefa-projeto-inexistente' },
      json: { title: 'Tarefa com projeto inválido', projectId: UUID_INEZISTENTE },
    });
    expect(projetoInexistente.status).toBe(404);

    const objetivoInexistente = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'tarefa-objetivo-inexistente' },
      json: { title: 'Tarefa com objetivo inválido', goalId: UUID_INEZISTENTE },
    });
    expect(objetivoInexistente.status).toBe(404);

    const marcoInexistente = await client.request('/tasks', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'tarefa-marco-inexistente' },
      json: {
        title: 'Tarefa com marco inválido',
        projectId: project.id,
        milestoneId: UUID_INEZISTENTE,
      },
    });
    expect(marcoInexistente.status).toBe(404);

    expect(await all<{ id: string }>('SELECT id FROM tasks')).toHaveLength(1);
    expect(
      await all<{ id: string }>("SELECT id FROM audit_log WHERE entity_type = 'task'"),
    ).toHaveLength(1);
  });

  it('valida self-loop, referências, duplicatas e ciclos ao substituir dependências', async () => {
    const a = await createTask('grafo-a');
    const b = await createTask('grafo-b');
    const c = await createTask('grafo-c');

    const primeiraLigacao = await setDependencies(a.id, 1, [b.id], 'grafo-a-b');
    expect(primeiraLigacao.status).toBe(200);

    const detalheA = await getTaskDetail(a.id);
    expect(detalheA).toMatchObject({
      status: 'todo',
      dependencyState: 'blocked',
      blockerIds: [b.id],
      executable: false,
    });
    expect(detalheA.reason).toBe('Aguarda 1 dependência.');
    expect(detalheA.dependencies).toHaveLength(1);
    const aresta = detalheA.dependencies[0];
    if (aresta === undefined) throw new Error('A dependência criada não foi retornada.');
    expect(aresta).toMatchObject({
      taskId: a.id,
      dependsOnTaskId: b.id,
      dependsOnTitle: b.title,
      dependsOnStatus: 'todo',
    });
    expect(aresta.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect((await getTaskDetail(b.id)).dependents.map((dependente) => dependente.id)).toEqual([
      a.id,
    ]);

    expectErroDoCliente((await setDependencies(a.id, 2, [a.id], 'grafo-self')).status);
    expectErroDoCliente(
      (await setDependencies(a.id, 2, [UUID_INEZISTENTE], 'grafo-inexistente')).status,
    );
    expect((await setDependencies(a.id, 2, [c.id, c.id], 'grafo-duplicada')).status).toBe(400);
    expectErroDoCliente((await setDependencies(b.id, 1, [a.id], 'grafo-ciclo')).status);
    expect((await getTaskDetail(b.id)).version).toBe(1);

    const substituicao = await setDependencies(a.id, 2, [c.id], 'grafo-substituicao');
    expect(substituicao.status).toBe(200);
    const detalheSubstituido = await getTaskDetail(a.id);
    expect(detalheSubstituido.version).toBe(3);
    expect(detalheSubstituido.dependencies.map((aresta) => aresta.dependsOnTaskId)).toEqual([c.id]);
    expect(detalheSubstituido.blockerIds).toEqual([c.id]);
    expect(
      await all<{ depends_on_task_id: string }>(
        'SELECT depends_on_task_id FROM task_dependencies WHERE task_id = ?',
        a.id,
      ),
    ).toEqual([{ depends_on_task_id: c.id }]);

    const auditorias = await all<{ before_json: string; after_json: string }>(
      "SELECT before_json, after_json FROM audit_log WHERE entity_type = 'task' AND entity_id = ? ORDER BY id",
      a.id,
    );
    expect(auditorias).toHaveLength(3);
    const snapshots = auditorias
      .map((auditoria) => `${auditoria.before_json ?? ''} ${auditoria.after_json ?? ''}`)
      .join(' ');
    expect(snapshots).not.toContain(a.title);
    expect(snapshots).not.toContain(b.title);
    expect(snapshots).not.toContain(c.title);
  });

  it('desbloqueia pré-requisito cancelado, conclui de forma idempotente e preserva bloqueio manual', async () => {
    const preRequisito = await createTask('pre-requisito');
    const dependente = await createTask('dependente');

    const ligacao = await setDependencies(dependente.id, 1, [preRequisito.id], 'cancelamento-pre');
    expect(ligacao.status).toBe(200);
    let detalhe = await getTaskDetail(dependente.id);
    expect(detalhe.status).toBe('todo');
    expect(detalhe.dependencyState).toBe('blocked');
    expect(detalhe.blockerIds).toEqual([preRequisito.id]);
    expect(detalhe.executable).toBe(false);

    const cancelamento = await client.request(`/tasks/${preRequisito.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'cancelamento-pre-valido', 'If-Match': '"1"' },
      json: { status: 'cancelled', version: 1 },
    });
    expect(cancelamento.status).toBe(200);

    detalhe = await getTaskDetail(dependente.id);
    expect(detalhe).toMatchObject({
      dependencyState: 'ready',
      blockerIds: [],
      executable: true,
    });
    expect(detalhe.reason).toBe('Dependências concluídas ou canceladas.');

    const conclusao = await client.request(`/tasks/${dependente.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'conclusao-dependente', 'If-Match': '"2"' },
      json: { version: 2 },
    });
    expect(conclusao.status).toBe(200);
    const original = await bodyOf<Envelope<TaskDto>>(conclusao.clone());
    expect(original.data).toMatchObject({
      status: 'completed',
      version: 3,
      dependencyState: 'none',
      blockerIds: [],
      executable: false,
    });
    expect(original.data.completedAt).not.toBeNull();

    const replay = await client.request(`/tasks/${dependente.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'conclusao-dependente', 'If-Match': '"2"' },
      json: { version: 2 },
    });
    expect(replay.status).toBe(200);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await bodyOf<Envelope<TaskDto>>(replay)).toEqual(original);

    const segundaConclusao = await client.request(`/tasks/${dependente.id}/complete`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'conclusao-duplicada', 'If-Match': '"3"' },
      json: { version: 3 },
    });
    expect(segundaConclusao.status).toBe(409);
    expect(
      await all<{ id: string }>(
        "SELECT id FROM audit_log WHERE entity_type = 'task' AND entity_id = ?",
        dependente.id,
      ),
    ).toHaveLength(3);

    const manual = await createTask('bloqueio-manual');
    const bloqueio = await client.request(`/tasks/${manual.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'bloqueio-manual-valido', 'If-Match': '"1"' },
      json: { status: 'blocked', version: 1 },
    });
    expect(bloqueio.status).toBe(200);
    const detalheManual = await getTaskDetail(manual.id);
    expect(detalheManual).toMatchObject({
      status: 'blocked',
      dependencyState: 'none',
      blockerIds: [],
      executable: false,
    });
    expect(detalheManual.reason).toBe('Tarefa bloqueada manualmente.');
  });

  it('exige If-Match atual, faz soft delete e mantém texto livre fora da auditoria', async () => {
    const tituloInicial = 'Título sensível fixture tarefa';
    const descricaoInicial = 'Descrição sensível fixture tarefa';
    const tarefa = await createTask('edicao', {
      title: tituloInicial,
      description: descricaoInicial,
    });

    const semIfMatch = await client.request(`/tasks/${tarefa.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-sem-ifmatch' },
      json: { title: 'Edição sem versão', version: 1 },
    });
    expect(semIfMatch.status).toBe(400);

    const cabecalhoInvalido = await client.request(`/tasks/${tarefa.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-ifmatch-invalido', 'If-Match': 'abc' },
      json: { title: 'Edição com cabeçalho inválido', version: 1 },
    });
    expect(cabecalhoInvalido.status).toBe(400);

    const obsoleta = await client.request(`/tasks/${tarefa.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-obsoleta', 'If-Match': '"99"' },
      json: { title: 'Edição obsoleta', version: 99 },
    });
    expect(obsoleta.status).toBe(409);

    const divergente = await client.request(`/tasks/${tarefa.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-divergente', 'If-Match': '"1"' },
      json: { title: 'Edição divergente', version: 2 },
    });
    expect(divergente.status).toBe(400);

    const tituloAtualizado = 'Título atualizado fixture tarefa';
    const atualizada = await client.request(`/tasks/${tarefa.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-valida', 'If-Match': '"1"' },
      json: { title: tituloAtualizado, priority: 'critical', version: 1 },
    });
    expect(atualizada.status).toBe(200);
    expect((await bodyOf<Envelope<TaskDto>>(atualizada)).data).toMatchObject({
      title: tituloAtualizado,
      priority: 'critical',
      version: 2,
    });

    const removida = await client.request(`/tasks/${tarefa.id}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': 'exclusao-tarefa', 'If-Match': '"2"' },
    });
    expect(removida.status).toBe(200);
    expect((await bodyOf<Envelope<{ deleted: boolean }>>(removida)).data.deleted).toBe(true);
    expect((await client.request(`/tasks/${tarefa.id}`)).status).toBe(404);
    const listagem = await bodyOf<Envelope<TaskDto[]>>(await client.request('/tasks'));
    expect(listagem.data).toEqual([]);

    const linha = await all<{ deleted_at: string | null; version: number }>(
      'SELECT deleted_at, version FROM tasks WHERE id = ?',
      tarefa.id,
    );
    expect(linha).toHaveLength(1);
    expect(linha[0]?.deleted_at).not.toBeNull();
    expect(linha[0]?.version).toBe(3);

    const acoes = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'task' ORDER BY id",
    );
    expect(acoes.map((acao) => acao.action)).toEqual(['create', 'update', 'delete']);

    const snapshots = await all<{ before_json: string | null; after_json: string | null }>(
      "SELECT before_json, after_json FROM audit_log WHERE entity_type = 'task' ORDER BY id",
    );
    for (const snapshot of snapshots) {
      const texto = `${snapshot.before_json ?? ''} ${snapshot.after_json ?? ''}`;
      expect(texto).not.toContain(tituloInicial);
      expect(texto).not.toContain(descricaoInicial);
      expect(texto).not.toContain(tituloAtualizado);
    }
  });

  it('filtra, busca, limita e pagina tarefas com cursor opaco', async () => {
    const goal = await createGoal('listas');
    const alfa = await createTask('lista-alfa', {
      title: 'Tarefa alfa de teste',
      status: 'todo',
      priority: 'high',
      dueDate: FUTURO,
      goalId: goal.id,
    });
    const beta = await createTask('lista-beta', {
      title: 'Tarefa beta especial',
      status: 'in_progress',
      priority: 'low',
      dueDate: PASSADO,
    });
    const gama = await createTask('lista-gama', {
      title: 'Tarefa gama',
      status: 'completed',
      priority: 'critical',
      dueDate: '2999-01-02',
    });

    const porStatus = await bodyOf<Envelope<TaskDto[]>>(await client.request('/tasks?status=todo'));
    expect(porStatus.data.map((tarefa) => tarefa.id)).toEqual([alfa.id]);

    const porPrioridade = await bodyOf<Envelope<TaskDto[]>>(
      await client.request('/tasks?priority=critical'),
    );
    expect(porPrioridade.data.map((tarefa) => tarefa.id)).toEqual([gama.id]);

    const porObjetivo = await bodyOf<Envelope<TaskDto[]>>(
      await client.request(`/tasks?goalId=${goal.id}`),
    );
    expect(porObjetivo.data.map((tarefa) => tarefa.id)).toEqual([alfa.id]);

    const porBusca = await bodyOf<Envelope<TaskDto[]>>(
      await client.request('/tasks?search=especial'),
    );
    expect(porBusca.data.map((tarefa) => tarefa.id)).toEqual([beta.id]);

    const vencidas = await bodyOf<Envelope<TaskDto[]>>(
      await client.request('/tasks?dueBefore=2020-06-01'),
    );
    expect(vencidas.data.map((tarefa) => tarefa.id)).toEqual([beta.id]);
    expect(vencidas.data[0]?.overdue).toBe(true);

    const futuras = await bodyOf<Envelope<TaskDto[]>>(
      await client.request('/tasks?dueAfter=2999-01-01'),
    );
    expect(futuras.data.map((tarefa) => tarefa.id).sort()).toEqual([alfa.id, gama.id].sort());

    const primeira = await bodyOf<Envelope<TaskDto[]>>(await client.request('/tasks?limit=2'));
    expect(primeira.data).toHaveLength(2);
    expect(primeira.meta.hasMore).toBe(true);
    expect(primeira.meta.nextCursor).toMatch(/^task:[0-9a-f-]{36}$/);

    const segunda = await bodyOf<Envelope<TaskDto[]>>(
      await client.request(
        `/tasks?limit=2&cursor=${encodeURIComponent(primeira.meta.nextCursor ?? '')}`,
      ),
    );
    expect(segunda.data).toHaveLength(1);
    expect(segunda.data.map((tarefa) => tarefa.id)).not.toContain(primeira.data[0]?.id);
    expect(segunda.meta.hasMore).toBe(false);
    expect((await client.request('/tasks?limit=201')).status).toBe(400);
  });
});
