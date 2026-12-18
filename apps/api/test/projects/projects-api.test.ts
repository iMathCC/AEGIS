import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { all, applyExecutionSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean; truncated?: boolean };
}

interface ProgressDto {
  percent: number | null;
  basis: string;
  algorithmVersion: string;
  completedTasks: number;
  eligibleTasks: number;
  totalTasks: number;
}

interface ProjectDto {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  startDate: string | null;
  targetDate: string | null;
  completedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  goalIds: string[];
  progress: ProgressDto;
}

interface MilestoneDto {
  id: string;
  projectId: string;
  title: string;
  dueDate: string | null;
  status: string;
  position: number;
  completedAt: string | null;
  version: number;
}

interface ProjectDetailDto extends ProjectDto {
  milestones: MilestoneDto[];
  milestoneProgress: ProgressDto;
}

const UUID_INEZISTENTE = '0193a4d0-0000-7000-8000-0000000000ff';

describe('API de Projetos da Entrega 14', () => {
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
      headers: { 'Idempotency-Key': `goal-${key}` },
      json: { areaKey: 'career', title: `Objetivo de teste ${key}`, status: 'active', priority: 3 },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<{ id: string }>>(response)).data;
  }

  async function createProject(
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<ProjectDto> {
    const response = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': `projeto-${key}` },
      json: { title: `Projeto de teste ${key}`, ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<ProjectDto>>(response)).data;
  }

  async function createMilestone(
    project: ProjectDto,
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<MilestoneDto> {
    const response = await client.request(`/projects/${project.id}/milestones`, {
      method: 'POST',
      headers: {
        'Idempotency-Key': `marco-${key}`,
        'If-Match': `"${project.version}"`,
      },
      json: { title: `Marco de teste ${key}`, version: project.version, ...overrides },
    });
    expect(response.status).toBe(201);
    return (await bodyOf<Envelope<MilestoneDto>>(response)).data;
  }

  it('rejeita acesso sem sessão, CSRF ausente/inválido e entradas malformadas', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request('/projects')).status).toBe(401);
    expect(
      (
        await anonymous.request('/projects', {
          method: 'POST',
          json: { title: 'Projeto anônimo' },
          headers: { 'Idempotency-Key': 'anonimo' },
        })
      ).status,
    ).toBe(401);

    const semCsrf = await client.request('/projects', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Idempotency-Key': 'sem-csrf' },
      json: { title: 'Projeto sem CSRF' },
    });
    expect(semCsrf.status).toBe(403);

    const csrfInvalido = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'csrf-invalido', 'X-CSRF-Token': 'token-forjado' },
      json: { title: 'Projeto com CSRF inválido' },
    });
    expect(csrfInvalido.status).toBe(403);

    const jsonMalformado = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'json-malformado' },
      body: '{"title":',
    });
    expect(jsonMalformado.status).toBe(400);

    const campoDesconhecido = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'campo-extra' },
      json: { title: 'Projeto com campo extra', campoNaoContratado: 1 },
    });
    expect(campoDesconhecido.status).toBe(400);

    const enumInvalido = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'enum-invalido' },
      json: { title: 'Projeto com situação inválida', status: 'doing' },
    });
    expect(enumInvalido.status).toBe(400);

    const prioridadeInvalida = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'prioridade-invalida' },
      json: { title: 'Projeto com prioridade inválida', priority: 5 },
    });
    expect(prioridadeInvalida.status).toBe(400);

    const dataImpossivel = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'data-impossivel' },
      json: { title: 'Projeto com data impossível', targetDate: '2026-02-30' },
    });
    expect(dataImpossivel.status).toBe(400);

    expect((await client.request('/projects?limit=201')).status).toBe(400);
    expect((await client.request('/projects?status=done')).status).toBe(400);
    expect((await client.request(`/projects/${UUID_INEZISTENTE}`)).status).toBe(404);
    expect(await all<{ id: string }>('SELECT id FROM projects')).toEqual([]);
  });

  it('cria projeto com proveniência e auditoria atômica, com replay e conflito de idempotência', async () => {
    const goal = await createGoal('vinculo-criacao');
    const response = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-projeto' },
      json: {
        title: 'Projeto com origem manual',
        description: 'Descrição de teste',
        status: 'active',
        priority: 'high',
        goalIds: [goal.id],
        milestones: [{ title: 'Entrega inicial', position: 0 }],
      },
    });
    expect(response.status).toBe(201);
    const respostaOriginal = await bodyOf<Envelope<ProjectDto>>(response.clone());
    const created = respostaOriginal.data;
    expect(created).toMatchObject({
      title: 'Projeto com origem manual',
      status: 'active',
      priority: 'high',
      version: 1,
      goalIds: [goal.id],
      progress: { percent: null, basis: 'none' },
    });
    expect(response.headers.get('x-request-id')).toBeTruthy();

    const stored = await all<{ source_id: string; version: number; op_id: string }>(
      'SELECT source_id, version, created_operation_id AS op_id FROM projects WHERE id = ?',
      created.id,
    );
    expect(stored).toEqual([{ source_id: 'src_manual', version: 1, op_id: expect.any(String) }]);
    expect(stored[0]?.op_id).toMatch(/^[A-Za-z0-9_-]+$/);

    const audits = await all<{ entity_type: string; action: string; request_id: string }>(
      "SELECT entity_type, action, request_id FROM audit_log WHERE entity_type IN ('project','project_milestone') ORDER BY id",
    );
    expect(audits).toHaveLength(1);
    expect(audits.map((audit) => audit.action)).toEqual(['create']);
    expect(audits.every((audit) => audit.request_id === response.headers.get('x-request-id'))).toBe(
      true,
    );

    const milestoneStored = await all<{ source_id: string; created_operation_id: string }>(
      'SELECT source_id, created_operation_id FROM project_milestones WHERE project_id = ?',
      created.id,
    );
    expect(milestoneStored).toEqual([
      { source_id: 'src_manual', created_operation_id: stored[0]?.op_id },
    ]);

    const replay = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-projeto' },
      json: {
        title: 'Projeto com origem manual',
        description: 'Descrição de teste',
        status: 'active',
        priority: 'high',
        goalIds: [goal.id],
        milestones: [{ title: 'Entrega inicial', position: 0 }],
      },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await bodyOf<Envelope<ProjectDto>>(replay)).toEqual(respostaOriginal);

    const conflito = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'criacao-projeto' },
      json: { title: 'Projeto com conteúdo diferente' },
    });
    expect(conflito.status).toBe(409);

    const objetivoInexistente = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'objetivo-inexistente' },
      json: { title: 'Projeto com vínculo inválido', goalIds: [UUID_INEZISTENTE] },
    });
    expect(objetivoInexistente.status).toBe(404);
    expect(await all<{ id: string }>('SELECT id FROM projects')).toHaveLength(1);
  });

  it('exige If-Match versão atual, rejeita versão obsoleta e não grava auditoria órfã', async () => {
    const project = await createProject('edicao');

    const semIfMatch = await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-sem-ifmatch' },
      json: { title: 'Projeto editado sem versão', version: 1 },
    });
    expect(semIfMatch.status).toBe(400);

    const cabecalhoInvalido = await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-ifmatch-invalido', 'If-Match': 'abc' },
      json: { title: 'Projeto editado com cabeçalho inválido', version: 1 },
    });
    expect(cabecalhoInvalido.status).toBe(400);

    const obsoleto = await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-obsoleta', 'If-Match': '"99"' },
      json: { title: 'Projeto editado com versão obsoleta', version: 99 },
    });
    expect(obsoleto.status).toBe(409);
    expect((await bodyOf<{ error: { code: string } }>(obsoleto)).error.code).toBe('CONFLICT');

    const versaoDivergente = await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-corpo-divergente', 'If-Match': '"1"' },
      json: { title: 'Projeto com versão divergente no corpo', version: 2 },
    });
    expect(versaoDivergente.status).toBe(400);

    const valido = await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'edicao-valida', 'If-Match': '"1"' },
      json: { title: 'Projeto editado com versão atual', priority: 'critical', version: 1 },
    });
    expect(valido.status).toBe(200);
    expect((await bodyOf<Envelope<ProjectDto>>(valido)).data).toMatchObject({
      version: 2,
      priority: 'critical',
    });

    const auditorias = await all<{ action: string; after_json: string }>(
      "SELECT action, after_json FROM audit_log WHERE entity_type = 'project' ORDER BY id",
    );
    expect(auditorias.map((auditoria) => auditoria.action)).toEqual(['create', 'update']);
    expect(auditorias[1]?.after_json).not.toContain('Projeto editado com versão atual');
  });

  it('substitui vínculos com objetivos sem duplicar dados e valida referências', async () => {
    const goalA = await createGoal('vinculo-a');
    const goalB = await createGoal('vinculo-b');
    const project = await createProject('vinculos', { goalIds: [goalA.id] });
    expect(
      (await bodyOf<Envelope<ProjectDetailDto>>(await client.request(`/projects/${project.id}`)))
        .data.goalIds,
    ).toEqual([goalA.id]);

    const atualizado = await client.request(`/projects/${project.id}/goals`, {
      method: 'PUT',
      headers: { 'Idempotency-Key': 'vinculos-atualizados', 'If-Match': `"${project.version}"` },
      json: { goalIds: [goalA.id, goalB.id, goalA.id], version: project.version },
    });
    expect(atualizado.status).toBe(200);
    const detalhe = (
      await bodyOf<Envelope<ProjectDetailDto>>(await client.request(`/projects/${project.id}`))
    ).data;
    expect(detalhe.version).toBe(project.version + 1);
    expect(detalhe.goalIds).toEqual([goalA.id, goalB.id]);

    const links = await all<{ goal_id: string }>(
      'SELECT goal_id FROM project_goals WHERE project_id = ? ORDER BY goal_id',
      project.id,
    );
    expect(links).toEqual([{ goal_id: goalA.id }, { goal_id: goalB.id }]);

    const referenciaInvalida = await client.request(`/projects/${detalhe.id}/goals`, {
      method: 'PUT',
      headers: { 'Idempotency-Key': 'vinculos-invalidos', 'If-Match': `"${detalhe.version}"` },
      json: { goalIds: [UUID_INEZISTENTE], version: detalhe.version },
    });
    expect(referenciaInvalida.status).toBe(404);
  });

  it('gerencia marcos com versão própria e progresso derivado sem contar cancelados', async () => {
    let project = await createProject('marcos', { status: 'active' });
    const milestone = await createMilestone(project, 'um', { position: 1 });
    expect(milestone).toMatchObject({ status: 'pending', position: 1, completedAt: null });
    expect(
      await all<{ version: number }>(
        'SELECT version FROM project_milestones WHERE id = ?',
        milestone.id,
      ),
    ).toEqual([{ version: 1 }]);

    let detalhe = (
      await bodyOf<Envelope<ProjectDetailDto>>(await client.request(`/projects/${project.id}`))
    ).data;
    expect(detalhe.milestones).toHaveLength(1);
    expect(detalhe.milestoneProgress).toMatchObject({ percent: 0, basis: 'tasks' });

    const semIfMatch = await client.request(`/projects/${project.id}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'marco-sem-ifmatch' },
      json: { status: 'completed', version: 1 },
    });
    expect(semIfMatch.status).toBe(400);

    const concluido = await client.request(`/projects/${project.id}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'marco-concluido', 'If-Match': '"1"' },
      json: { status: 'completed', version: 1 },
    });
    expect(concluido.status).toBe(200);
    const concluidoDto = (await bodyOf<Envelope<MilestoneDto>>(concluido)).data;
    expect(concluidoDto).toMatchObject({ status: 'completed' });
    expect(concluidoDto.completedAt).not.toBeNull();
    expect(
      await all<{ version: number }>(
        'SELECT version FROM project_milestones WHERE id = ?',
        milestone.id,
      ),
    ).toEqual([{ version: 2 }]);

    const obsoleto = await client.request(`/projects/${project.id}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'marco-obsoleto', 'If-Match': '"1"' },
      json: { status: 'pending', version: 1 },
    });
    expect(obsoleto.status).toBe(409);

    project = (await bodyOf<Envelope<ProjectDto>>(await client.request(`/projects/${project.id}`)))
      .data;
    const segundo = await createMilestone(project, 'dois', { position: 2 });
    detalhe = (
      await bodyOf<Envelope<ProjectDetailDto>>(await client.request(`/projects/${project.id}`))
    ).data;
    expect(detalhe.milestones.map((item) => item.id)).toEqual([milestone.id, segundo.id]);
    expect(detalhe.milestoneProgress).toMatchObject({ percent: 50, basis: 'tasks' });

    const MarcoDeOutroProjeto = await createProject('outro-marco');
    const cruzado = await client.request(
      `/projects/${MarcoDeOutroProjeto.id}/milestones/${milestone.id}`,
      {
        method: 'PATCH',
        headers: { 'Idempotency-Key': 'marco-cruzado', 'If-Match': '"2"' },
        json: { status: 'pending', version: 2 },
      },
    );
    expect(cruzado.status).toBe(404);
  });

  it('faz soft delete preservando histórico e removendo o projeto das listagens', async () => {
    const project = await createProject('exclusao');
    const removido = await client.request(`/projects/${project.id}`, {
      method: 'DELETE',
      headers: { 'Idempotency-Key': 'exclusao-valida', 'If-Match': '"1"' },
    });
    expect(removido.status).toBe(200);
    expect((await bodyOf<Envelope<{ deleted: boolean }>>(removido)).data.deleted).toBe(true);
    expect((await client.request(`/projects/${project.id}`)).status).toBe(404);
    expect((await bodyOf<Envelope<ProjectDto[]>>(await client.request('/projects'))).data).toEqual(
      [],
    );

    const linha = await all<{ deleted_at: string | null; version: number }>(
      'SELECT deleted_at, version FROM projects WHERE id = ?',
      project.id,
    );
    expect(linha).toHaveLength(1);
    expect(linha[0]?.deleted_at).not.toBeNull();
    expect(linha[0]?.version).toBe(2);

    const acoes = await all<{ action: string }>(
      "SELECT action FROM audit_log WHERE entity_type = 'project' ORDER BY id",
    );
    expect(acoes.map((acao) => acao.action)).toEqual(['create', 'delete']);
  });

  it('filtra, busca, limita e pagina com cursor sem OFFSET', async () => {
    const goal = await createGoal('filtro-projetos');
    const alfa = await createProject('alfa', {
      status: 'active',
      priority: 'high',
      goalIds: [goal.id],
    });
    await createProject('beta', {
      status: 'paused',
      priority: 'low',
      title: 'Projeto especial de teste',
    });
    await createProject('gama', { status: 'active', priority: 'critical' });

    const porStatus = await bodyOf<Envelope<ProjectDto[]>>(
      await client.request('/projects?status=active'),
    );
    expect(porStatus.data.map((projeto) => projeto.id).sort()).toEqual(
      [
        alfa.id,
        (
          await all<{ id: string }>(
            "SELECT id FROM projects WHERE status = 'active' AND id <> ?",
            alfa.id,
          )
        )[0]?.id,
      ].sort(),
    );

    const porPrioridade = await bodyOf<Envelope<ProjectDto[]>>(
      await client.request('/projects?priority=critical'),
    );
    expect(porPrioridade.data).toHaveLength(1);
    expect(porPrioridade.data[0]?.priority).toBe('critical');

    const porObjetivo = await bodyOf<Envelope<ProjectDto[]>>(
      await client.request(`/projects?goalId=${goal.id}`),
    );
    expect(porObjetivo.data.map((projeto) => projeto.id)).toEqual([alfa.id]);

    const porBusca = await bodyOf<Envelope<ProjectDto[]>>(
      await client.request('/projects?search=especial'),
    );
    expect(porBusca.data).toHaveLength(1);
    expect(porBusca.data[0]?.title).toContain('especial');

    const primeira = await client.request('/projects?limit=2');
    const pagina1 = await bodyOf<Envelope<ProjectDto[]>>(primeira);
    expect(pagina1.data).toHaveLength(2);
    expect(pagina1.meta.hasMore).toBe(true);
    expect(pagina1.meta.nextCursor).toBeTruthy();

    const segunda = await client.request(
      `/projects?limit=2&cursor=${encodeURIComponent(pagina1.meta.nextCursor ?? '')}`,
    );
    const pagina2 = await bodyOf<Envelope<ProjectDto[]>>(segunda);
    expect(segunda.status).toBe(200);
    expect(pagina2.data).toHaveLength(1);
    expect(pagina2.data.map((projeto) => projeto.id)).not.toContain(pagina1.data[0]?.id);
    expect(pagina2.meta.hasMore).toBe(false);
    expect((await client.request('/projects?cursor=invalido')).status).toBe(400);
  });

  it('mantém texto livre fora dos snapshots de auditoria em todas as mutações', async () => {
    const tituloSecreto = 'Título sensível fixture projeto';
    const descricaoSecreta = 'Descrição sensível fixture projeto';
    const project = await createProject('auditoria', {
      title: tituloSecreto,
      description: descricaoSecreta,
    });
    const milestone = await createMilestone(project, 'auditoria', {
      title: 'Marco sensível fixture',
    });
    await client.request(`/projects/${milestone.projectId}/milestones/${milestone.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'auditoria-marco', 'If-Match': '"1"' },
      json: { status: 'completed', version: 1 },
    });
    await client.request(`/projects/${project.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'auditoria-edicao', 'If-Match': '"2"' },
      json: { title: 'Título atualizado fixture', version: 2 },
    });

    const snapshots = await all<{ before_json: string | null; after_json: string | null }>(
      "SELECT before_json, after_json FROM audit_log WHERE entity_type IN ('project','project_milestone') ORDER BY id",
    );
    expect(snapshots.length).toBeGreaterThanOrEqual(4);
    for (const snapshot of snapshots) {
      const texto = `${snapshot.before_json ?? ''} ${snapshot.after_json ?? ''}`;
      expect(texto).not.toContain(tituloSecreto);
      expect(texto).not.toContain(descricaoSecreta);
      expect(texto).not.toContain('Marco sensível fixture');
      expect(texto).not.toContain('Título atualizado fixture');
    }
  });
});
