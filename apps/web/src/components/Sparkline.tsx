export interface SparkPoint {
  readonly label: string;
  readonly value: number;
}

/**
 * Mini-gráfico em SVG, sem biblioteca. Acessível: o `title` descreve a série e o texto
 * alternativo resume primeiro, último, mínimo e máximo.
 */
export function Sparkline({
  points,
  title,
  format,
}: {
  readonly points: readonly SparkPoint[];
  readonly title: string;
  readonly format: (value: number) => string;
}) {
  if (points.length < 2) {
    return <p className="text-xs text-muted-foreground">Registros insuficientes para o gráfico.</p>;
  }
  const width = 240;
  const height = 56;
  const pad = 4;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((p.value - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const summary = `${title}: de ${format(first.value)} em ${first.label} a ${format(last.value)} em ${last.label}; mínimo ${format(min)}, máximo ${format(max)}.`;
  return (
    <svg
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${width} ${height}`}
      className="h-14 w-full max-w-60 text-primary"
    >
      <title>{summary}</title>
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={coords.join(' ')}
      />
      <circle
        cx={coords[coords.length - 1]!.split(',')[0]}
        cy={coords[coords.length - 1]!.split(',')[1]}
        r="3"
        fill="currentColor"
      />
    </svg>
  );
}
