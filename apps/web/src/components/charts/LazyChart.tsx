import { lazy, Suspense } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { useNearViewport } from '@/lib/use-near-viewport';

const EChartImpl = lazy(() => import('./EChartImpl'));

interface LazyChartProps {
  option: EChartsCoreOption;
  ariaLabel: string;
}

/** Mesma altura do gráfico: nada salta quando ele aparece. */
function ChartPlaceholder() {
  return (
    <p className="grid h-60 w-full place-items-center rounded-lg bg-muted/40 text-sm text-muted-foreground">
      Carregando gráfico…
    </p>
  );
}

/** Baixa e desenha o gráfico só quando ele está perto de aparecer na tela. */
export function LazyChart({ option, ariaLabel }: LazyChartProps) {
  const [ref, near] = useNearViewport<HTMLDivElement>('200px');
  return (
    <div ref={ref}>
      {/* Não recarrega sozinho: a tela em volta pode ter texto digitado. */}
      <ErrorBoundary
        title="Gráfico indisponível"
        message="O restante da tela continua funcionando. Tentar de novo recarrega a página."
      >
        {near ? (
          <Suspense fallback={<ChartPlaceholder />}>
            <EChartImpl option={option} ariaLabel={ariaLabel} />
          </Suspense>
        ) : (
          <ChartPlaceholder />
        )}
      </ErrorBoundary>
    </div>
  );
}
