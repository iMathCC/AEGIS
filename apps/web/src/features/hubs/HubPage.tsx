import { Link } from 'react-router';
import { Icon } from '@/components/icons';
import { availabilityLabel, destinationItems, type Destination } from '@/lib/navigation';

/** Página-índice de um destino: mostra o que há nele e leva ao item certo. */
export function HubPage({ destination }: { destination: Destination }) {
  const items = destinationItems(destination);
  return (
    <section aria-labelledby="hub-title" className="space-y-6">
      <div>
        <h2 id="hub-title" className="text-xl font-semibold tracking-tight">
          {destination.label}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{destination.description}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              to={item.path}
              className="flex h-full min-h-11 gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="mt-0.5 text-primary" aria-hidden="true">
                <Icon name={item.key} size={20} />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {item.description}
                </span>
                {item.availability !== 'available' && (
                  <span className="mt-2 inline-block rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
                    {availabilityLabel(item.availability)}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {destination.extras !== undefined && destination.extras.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {destination.extras.map((extra) => (
            <li key={extra.path}>
              <Link
                to={extra.path}
                className="flex h-full min-h-11 flex-col rounded-xl border border-primary/30 bg-primary/5 p-4 transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-sm font-medium">{extra.label}</span>
                <span className="mt-0.5 text-xs text-muted-foreground">{extra.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
