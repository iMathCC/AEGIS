import { Link } from 'react-router';
import type { AttentionItem } from './attention';

const DOT: Record<AttentionItem['severity'], string> = {
  high: 'bg-destructive',
  medium: 'bg-amber-500',
  low: 'bg-muted-foreground',
};
const SEVERITY_TEXT: Record<AttentionItem['severity'], string> = {
  high: 'Urgente',
  medium: 'Atenção',
  low: 'Observação',
};

/** "Atenção": o que exige uma decisão, cada item com o botão que o resolve. */
export function AttentionCard({
  items,
  ready,
}: {
  items: readonly AttentionItem[];
  ready: boolean;
}) {
  return (
    <section aria-labelledby="today-attention-title">
      <h3 id="today-attention-title" className="text-base font-semibold">
        Atenção
      </h3>
      {!ready ? (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          Verificando o que precisa de atenção…
        </p>
      ) : items.length === 0 ? (
        <p className="mt-3 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Nada pede atenção agora: sem atrasos, bloqueios ou lacunas no plano.
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4"
            >
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span
                    className={`size-2 shrink-0 rounded-full ${DOT[item.severity]}`}
                    aria-hidden="true"
                  />
                  <span className="sr-only">{SEVERITY_TEXT[item.severity]}: </span>
                  {item.title}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
              </div>
              <Link
                to={item.href}
                className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              >
                {item.actionLabel}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
