import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const EChartImpl = lazy(() => import('./EChartImpl'));

interface LazyChartProps {
  option: EChartsCoreOption;
  ariaLabel: string;
}

/** Verdadeiro quando o elemento está na tela ou prestes a entrar, e daí em diante. */
function useNearViewport() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (near || element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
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
  const { ref, near } = useNearViewport();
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
