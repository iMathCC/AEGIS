import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ExecutionPage } from '@/features/execution/ExecutionPage';
import { PlanningPage } from '@/features/planning/PlanningPage';
import { StrategyPage } from '@/features/planning/StrategyPage';
import { GoalDetail } from '@/features/goals/GoalDetail';
import { ExecutionSignals } from '@/features/execution/ExecutionSignals';
import { riskKindLabel, severityLabel, timelineKindLabel } from '@/features/execution/format';
import {
  activityLabel,
  formatLocalDate,
  formatPercent,
  goalIdFromUrl,
  priorityLabel,
  progressBasisLabel,
  projectStatusLabel,
  taskStatusLabel,
} from '@/features/projects/format';
import { ProjectDetail } from '@/features/projects/ProjectDetail';
import { ProjectForm } from '@/features/projects/ProjectForm';
import { ProjectsPage } from '@/features/projects/ProjectsPage';
import { TaskDetail } from '@/features/tasks/TaskDetail';
import { TaskForm } from '@/features/tasks/TaskForm';
import { TasksPage } from '@/features/tasks/TasksPage';
import {
  executionDashboard,
  GOAL_ID,
  goal,
  projectDetail,
  task,
  taskDetail,
  timelineEvent,
} from './planning-fixtures';

const account = {
  user: {
    id: 'user-1',
    displayName: 'Usuário Teste',
    timezone: 'America/Sao_Paulo',
    locale: 'pt-BR',
    currency: 'BRL',
    setupCompletedAt: '2026-01-01T00:00:00.000Z',
  },
  counts: { passkeys: 1, activeSessions: 1 },
};

async function saved(): Promise<boolean> {
  return true;
}

function renderPage(element: ReactElement): string {
  return renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);
}

describe('formatação de planejamento e execução', () => {
  it('mantém ausência de dados distinta de zero', () => {
    expect(formatPercent(null)).toBe('Sem dados');
    expect(formatPercent(50)).toBe('50%');
    expect(formatLocalDate(null)).toBe('Sem data');
    expect(formatLocalDate('2026-11-21')).toBe('21/11/2026');
    expect(progressBasisLabel('none')).toBe('Sem dados suficientes');
    expect(projectStatusLabel('active')).toBe('Ativo');
    expect(taskStatusLabel('in_progress')).toBe('Em andamento');
    expect(priorityLabel('critical')).toBe('Crítica');
    expect(activityLabel('stalled')).toBe('Sem atividade recente');
    expect(riskKindLabel('OVERDUE_MILESTONE')).toBe('Marco atrasado');
    expect(severityLabel('high')).toBe('alta');
    expect(timelineKindLabel('completion')).toBe('Conclusão');
  });
});

describe('formulários de projetos e tarefas', () => {
  it('oferece criação acessível e habilita vínculo de objetivo quando existe dado real', () => {
    const html = renderToStaticMarkup(
      <ProjectForm
        goals={[goal]}
        project={null}
        busy={false}
        onSave={saved}
        onCancel={() => undefined}
      />,
    );
    expect(html).toContain('Criar projeto');
    expect(html).toContain('required');
    expect(html).toContain('Objetivos vinculados');
    expect(html).toContain('Objetivo vinculado');
    expect(html).not.toContain('Nenhum objetivo disponível');
  });

  it('não inventa objetivos em um formulário sem opções', () => {
    const html = renderToStaticMarkup(
      <ProjectForm
        goals={[]}
        project={null}
        busy={false}
        onSave={saved}
        onCancel={() => undefined}
      />,
    );
    expect(html).toContain('Nenhum objetivo disponível para vínculo nesta consulta.');
  });

  it('gera formulário de tarefa com situações, prioridades e dependências reais', () => {
    const html = renderToStaticMarkup(
      <TaskForm
        projects={[projectDetail]}
        goals={[goal]}
        candidates={[task]}
        task={null}
        busy={false}
        onSave={saved}
        onCancel={() => undefined}
      />,
    );
    expect(html).toContain('Criar tarefa');
    expect(html).toContain('Bloqueada');
    expect(html).toContain('Crítica');
    expect(html).toContain('Dependências iniciais');
    expect(html).toContain('Tarefa de teste');
  });
});

describe('painéis de detalhe', () => {
  const noopDetail = () => saved();
  const noop = () => undefined;

  it('mostra progresso ausente como ausência e marcos reais no detalhe de projeto', () => {
    const html = renderToStaticMarkup(
      <ProjectDetail
        detail={{
          status: 'ready',
          data: {
            ...projectDetail,
            progress: { ...projectDetail.progress, percent: null, basis: 'none' },
          },
        }}
        goals={[goal]}
        busy={false}
        onClose={noop}
        onEdit={noop}
        onRemove={noopDetail}
        onSetGoals={() => saved()}
        onAddMilestone={() => saved()}
        onUpdateMilestone={() => saved()}
      />,
    );
    expect(html).toContain('Sem dados');
    expect(html).toContain('Marco registrado');
    expect(html).toContain('project-progress-v1');
    expect(html).toContain('Excluir projeto');
  });

  it('exibe o motivo de bloqueio e a edição de dependências no detalhe da tarefa', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <TaskDetail
          detail={{
            status: 'ready',
            data: {
              ...taskDetail,
              dependencyState: 'blocked',
              executable: false,
              reason: 'Aguarda 1 dependência.',
              blockerIds: ['019a0000-0000-7000-8000-000000000009'],
            },
          }}
          candidates={[]}
          busy={false}
          onClose={noop}
          onEdit={noop}
          onStart={noopDetail}
          onComplete={noopDetail}
          onSetDependencies={() => saved()}
          onRemove={noopDetail}
        />
      </MemoryRouter>,
    );
    expect(html).toContain('Aguarda 1 dependência.');
    expect(html).toContain('Nenhuma outra tarefa disponível para dependência');
    expect(html).toContain('Iniciar tarefa');
    expect(html).toContain('Concluir tarefa');
    expect(html).toContain('Registrar observação');
    expect(html).toContain(`/observacoes?taskId=${taskDetail.id}`);
  });

  it('renderiza estados vazios sem detalhe selecionado', () => {
    const html = renderToStaticMarkup(
      <ProjectDetail
        detail={{ status: 'idle' }}
        goals={[]}
        busy={false}
        onClose={noop}
        onEdit={noop}
        onRemove={noopDetail}
        onSetGoals={() => saved()}
        onAddMilestone={() => saved()}
        onUpdateMilestone={() => saved()}
      />,
    );
    expect(html).toContain('Selecione um projeto');
  });
});

describe('cadeia Inteligência → Estratégia → Planejamento', () => {
  it('oferece a próxima etapa sem remover as rotas existentes', () => {
    const strategy = renderPage(<StrategyPage />);
    expect(strategy).toContain('href="/planejamento"');

    const planning = renderPage(<PlanningPage />);
    expect(planning).toContain('href="/inteligencia"');
  });
});

describe('painel e página de execução', () => {
  it('exibe sinais, próxima ação explicada e riscos com origem determinística', () => {
    const html = renderPage(<ExecutionSignals data={executionDashboard} />);
    expect(html).toContain('Próxima ação indicada pela regra');
    expect(html).toContain('Próxima ação: tarefa vence hoje, prioridade high.');
    expect(html).toContain('Tarefa atrasada real');
    expect(html).toContain('Vencida em 2026-11-20.');
    expect(html).toContain('next-action-v1');
    expect(html).toContain('execution-risk-v1');
    expect(html).toContain(`/tarefas?taskId=${executionDashboard.nextAction?.taskId}`);
    expect(html).toContain('Abrir tarefa indicada');
    expect(html).not.toContain('Recomendamos');
  });

  it('não sugere ação quando a API não calculou nenhuma', () => {
    const html = renderPage(
      <ExecutionSignals
        data={{
          ...executionDashboard,
          nextAction: null,
          risks: [],
          projects: [],
          signals: { ...executionDashboard.signals, activeProjects: 0, executableTasks: 0 },
        }}
      />,
    );
    expect(html).toContain('Nenhuma próxima ação calculada');
    expect(html).toContain('Nenhum risco calculado');
    expect(html).toContain('Nenhum projeto considerado');
  });

  it('renderiza a página com filtros e estados iniciais honestos', () => {
    const execution = renderPage(<ExecutionPage account={account} />);
    expect(execution).toContain('Data do painel');
    expect(execution).toContain('Linha do tempo');
    expect(execution).toContain('Carregando sinais de execução');

    const projects = renderPage(<ProjectsPage account={account} />);
    expect(projects).toContain('Carregando projetos');
    expect(projects).toContain('Novo projeto');

    const tasks = renderPage(<TasksPage account={account} />);
    expect(tasks).toContain('Carregando tarefas');
    expect(tasks).toContain('Nova tarefa');
  });

  it('mantém rótulos de eventos da linha do tempo sem inventar detalhes', () => {
    expect(timelineEvent.title).toBe('Tarefa concluída');
    expect(timelineEvent.detail).toBe('Registro real');
  });
});

describe('cadeia Objetivo → Projetos', () => {
  it('oferece navegação opcional para projetos do objetivo sem alterar seu progresso', () => {
    const html = renderPage(
      <GoalDetail
        detail={{ status: 'ready', data: { goal, milestones: [], history: [] } }}
        busy={false}
        onClose={() => undefined}
        onEdit={() => undefined}
        onSetStatus={() => saved()}
        onSetProgress={() => saved()}
        onAddMilestone={() => saved()}
        onUpdateMilestone={() => saved()}
      />,
    );
    expect(html).toContain(`/projetos?goalId=${GOAL_ID}`);
    expect(html).toContain('Ver projetos vinculados');
    expect(html).toContain('nenhum progresso é recalculado');
  });

  it('pré-carrega somente um goalId válido da URL', () => {
    expect(goalIdFromUrl(GOAL_ID)).toBe(GOAL_ID);
    expect(goalIdFromUrl('../../projetos')).toBe('');
    expect(goalIdFromUrl(null)).toBe('');
  });
});
