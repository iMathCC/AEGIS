import { NavLink, useLocation, useNavigate } from 'react-router';
import { Icon, type IconName } from '@/components/icons';
import { focusQuickCapture } from '@/lib/capture';
import { DESTINATIONS, destinationFor, type DestinationId } from '@/lib/navigation';

interface BottomBarProps {
  onOpenMore: () => void;
  moreOpen: boolean;
}

const BAR: readonly DestinationId[] = ['today', 'week', 'review'];

/**
 * Barra inferior do celular: Hoje · Semana · ＋ · Revisar · Mais. "Planejar" e "Vida"
 * ficam no primeiro bloco do menu "Mais". O botão central abre a captura rápida.
 */
export function BottomBar({ onOpenMore, moreOpen }: BottomBarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const current = destinationFor(location.pathname)?.id;
  const [today, week, review] = BAR.map((id) => DESTINATIONS.find((d) => d.id === id)!);

  const link = (destination: (typeof DESTINATIONS)[number]) => {
    const active = current === destination.id;
    return (
      <NavLink
        key={destination.id}
        to={destination.path}
        end={destination.path === '/'}
        aria-current={active ? 'page' : undefined}
        className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] focus-visible:ring-2 focus-visible:ring-ring ${
          active ? 'font-semibold text-primary' : 'text-muted-foreground'
        }`}
      >
        <Icon name={destination.iconKey as IconName} size={20} />
        {destination.label}
      </NavLink>
    );
  };

  return (
    <nav
      aria-label="Navegação rápida"
      className="fixed inset-x-0 bottom-0 z-20 flex items-stretch border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden"
    >
      {link(today!)}
      {link(week!)}
      <div className="flex flex-1 items-center justify-center">
        <button
          type="button"
          aria-label="Capturar tarefa"
          onClick={() => {
            navigate('/');
            focusQuickCapture();
          }}
          className="-mt-5 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background focus-visible:ring-ring"
        >
          <Icon name="plus" size={26} />
        </button>
      </div>
      {link(review!)}
      <button
        type="button"
        aria-label="Mais"
        aria-expanded={moreOpen}
        aria-controls="mobile-navigation"
        onClick={onOpenMore}
        className={`flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] focus-visible:ring-2 focus-visible:ring-ring ${
          moreOpen ? 'font-semibold text-primary' : 'text-muted-foreground'
        }`}
      >
        <Icon name="menu" size={20} />
        Mais
      </button>
    </nav>
  );
}
