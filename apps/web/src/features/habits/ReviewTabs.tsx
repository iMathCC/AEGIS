import { NavLink } from 'react-router';

const TABS = [
  { to: '/revisao', label: 'Semana' },
  { to: '/revisao/mes', label: 'Mês' },
  { to: '/revisao/ano', label: 'Ano' },
] as const;

/** Alterna entre as revisões da semana, do mês e do ano. */
export function ReviewTabs() {
  return (
    <nav aria-label="Período da revisão" className="flex gap-2">
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end
          className={({ isActive }) =>
            `inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium ${
              isActive
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background hover:bg-muted'
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
