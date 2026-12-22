export interface MapGoal {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly areaName: string;
}
export interface MapProject {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly goalIds: readonly string[];
}
export interface MapTask {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly projectId: string | null;
  readonly goalId: string | null;
}

export interface TreeCount {
  readonly total: number;
  readonly done: number;
}
export interface ProjectNode {
  readonly project: MapProject;
  readonly tasks: readonly MapTask[];
  readonly count: TreeCount;
}
export interface GoalNode {
  readonly goal: MapGoal;
  readonly projects: readonly ProjectNode[];
  /** Tarefas ligadas direto à meta, sem projeto. */
  readonly tasks: readonly MapTask[];
  readonly count: TreeCount;
}
export interface LifeMap {
  readonly goals: readonly GoalNode[];
  /** Projetos sem nenhuma meta. */
  readonly looseProjects: readonly ProjectNode[];
  /** Tarefas sem projeto e sem meta. */
  readonly looseTasks: readonly MapTask[];
}

const DONE = 'completed';
const IGNORED = new Set(['cancelled']);

function countOf(tasks: readonly MapTask[]): TreeCount {
  const valid = tasks.filter((task) => !IGNORED.has(task.status));
  return { total: valid.length, done: valid.filter((task) => task.status === DONE).length };
}

function sum(counts: readonly TreeCount[]): TreeCount {
  return counts.reduce(
    (acc, item) => ({ total: acc.total + item.total, done: acc.done + item.done }),
    { total: 0, done: 0 },
  );
}

/**
 * Meta → projeto → tarefa a partir dos vínculos que já existem. Um projeto ligado a
 * várias metas aparece em cada uma (a contagem da meta não o duplica entre metas: cada
 * meta soma só o que está sob ela). Itens sem vínculo ficam em grupos próprios, nunca
 * escondidos. Metas arquivadas/canceladas só entram se tiverem algo vinculado.
 */
export function buildLifeMap(
  goals: readonly MapGoal[],
  projects: readonly MapProject[],
  tasks: readonly MapTask[],
): LifeMap {
  const tasksByProject = new Map<string, MapTask[]>();
  const tasksByGoal = new Map<string, MapTask[]>();
  const looseTasks: MapTask[] = [];
  for (const task of tasks) {
    if (task.projectId !== null) {
      const list = tasksByProject.get(task.projectId) ?? [];
      list.push(task);
      tasksByProject.set(task.projectId, list);
    } else if (task.goalId !== null) {
      const list = tasksByGoal.get(task.goalId) ?? [];
      list.push(task);
      tasksByGoal.set(task.goalId, list);
    } else {
      looseTasks.push(task);
    }
  }

  const node = (project: MapProject): ProjectNode => {
    const own = tasksByProject.get(project.id) ?? [];
    return { project, tasks: own, count: countOf(own) };
  };

  const projectsByGoal = new Map<string, ProjectNode[]>();
  const looseProjects: ProjectNode[] = [];
  for (const project of projects) {
    const projectNode = node(project);
    if (project.goalIds.length === 0) looseProjects.push(projectNode);
    for (const goalId of project.goalIds) {
      const list = projectsByGoal.get(goalId) ?? [];
      list.push(projectNode);
      projectsByGoal.set(goalId, list);
    }
  }

  const inactive = new Set(['archived', 'cancelled', 'abandoned']);
  const goalNodes: GoalNode[] = [];
  for (const goal of goals) {
    const projectNodes = projectsByGoal.get(goal.id) ?? [];
    const direct = tasksByGoal.get(goal.id) ?? [];
    if (inactive.has(goal.status) && projectNodes.length === 0 && direct.length === 0) continue;
    goalNodes.push({
      goal,
      projects: projectNodes,
      tasks: direct,
      count: sum([...projectNodes.map((p) => p.count), countOf(direct)]),
    });
  }

  return { goals: goalNodes, looseProjects, looseTasks };
}
