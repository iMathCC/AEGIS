import { Link } from 'react-router';

interface OriginChipsProps {
  projectId: string | null;
  projectTitle: string | null;
  goalId: string | null;
  /** Título da meta, quando quem renderiza o conhece. */
  goalTitle?: string | null;
}

const CHIP =
  'inline-flex max-w-full items-center rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/** De onde a tarefa vem: projeto e meta, cada um levando ao seu lugar. */
export function OriginChips({ projectId, projectTitle, goalId, goalTitle }: OriginChipsProps) {
  if (projectId === null && goalId === null) {
    return <span className="text-[11px] text-muted-foreground">Sem projeto nem meta</span>;
  }
  return (
    <span className="flex flex-wrap gap-1">
      {projectId !== null ? (
        <Link to="/projetos" className={CHIP} title="Projeto">
          <span className="truncate">Projeto: {projectTitle ?? 'sem título'}</span>
        </Link>
      ) : null}
      {goalId !== null ? (
        <Link to={`/projetos?goalId=${encodeURIComponent(goalId)}`} className={CHIP} title="Meta">
          <span className="truncate">Meta: {goalTitle ?? 'vinculada'}</span>
        </Link>
      ) : null}
    </span>
  );
}
