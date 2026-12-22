import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { useResolvedTheme } from '@/lib/theme';

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, CanvasRenderer]);

export interface EChartProps {
  option: EChartsCoreOption;
  ariaLabel: string;
}

/** Lê os tokens do tema ativo para o canvas, que não enxerga variáveis CSS. */
function themeFromTokens() {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const axis = {
    axisLine: { lineStyle: { color: token('--border') } },
    axisTick: { lineStyle: { color: token('--border') } },
    axisLabel: { color: token('--muted-foreground') },
    nameTextStyle: { color: token('--muted-foreground') },
    splitLine: { lineStyle: { color: token('--border') } },
  };
  return {
    color: [token('--primary'), token('--chart-2'), token('--chart-3')],
    textStyle: { color: token('--foreground') },
    categoryAxis: axis,
    valueAxis: axis,
    tooltip: {
      backgroundColor: token('--card'),
      borderColor: token('--border'),
      textStyle: { color: token('--foreground') },
    },
  };
}

/** Implementação pesada: carregada apenas quando o gráfico entra na tela. */
export default function EChartImpl({ option, ariaLabel }: EChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (element === null) return;
    const chart = echarts.init(element, themeFromTokens(), { renderer: 'canvas' });
    chartRef.current = chart;
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);
    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    chartRef.current?.setOption(option, true);
  }, [option, theme]);

  return <div ref={containerRef} className="h-60 w-full" role="img" aria-label={ariaLabel} />;
}
