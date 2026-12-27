/**
 * Texto do banco → valor do contrato. O D1 devolve `string`; um valor que esta versão não conhece
 * (por exemplo, gravado por uma versão mais nova antes de um rollback) cai no estado mais neutro.
 */
function stored<const T extends string>(values: readonly T[], fallback: NoInfer<T>) {
  const is = (value: string): value is T => (values as readonly string[]).includes(value);
  return { is, as: (value: string): T => (is(value) ? value : fallback) };
}

const taskStatus = stored(['todo', 'in_progress', 'blocked', 'completed', 'cancelled'], 'todo');
const projectStatus = stored(
  ['planned', 'active', 'paused', 'completed', 'cancelled', 'archived'],
  'planned',
);

export const isTaskStatus = taskStatus.is;
export const asTaskStatus = taskStatus.as;
export const isProjectStatus = projectStatus.is;
export const asProjectStatus = projectStatus.as;
export const asMilestoneStatus = stored(
  ['pending', 'in_progress', 'completed', 'cancelled'],
  'pending',
).as;
export const asPriority = stored(['low', 'medium', 'high', 'critical'], 'medium').as;
export const asGoalStatus = stored(
  ['draft', 'active', 'paused', 'achieved', 'cancelled'],
  'draft',
).as;
export const asGoalHorizon = stored(['short', 'medium', 'long'], 'medium').as;
export const asProgressMode = stored(['manual', 'metrics', 'tasks', 'hybrid'], 'manual').as;
export const asHistoryAction = stored(['create', 'update', 'delete', 'restore'], 'update').as;
