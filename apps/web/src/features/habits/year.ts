export function cumulative(values: readonly number[]): number[] {
  let total = 0;
  return values.map((value) => (total += value));
}

/** Linha acumulada em um quadro de 320×150: começa em zero e avança um passo por mês. */
export function booksPath(values: readonly number[], top: number): string {
  const y = (value: number) => Math.round((130 - (value / top) * 115) * 10) / 10;
  return values.reduce(
    (path, value, index) => `${path}L${10 + (index + 1) * 25} ${y(value)}`,
    'M10 130',
  );
}

/** Meta do ano em trimestres; a sobra vai primeiro para o 1º e o 4º, que têm férias. */
export function splitYear(total: number): number[] {
  const whole = Math.max(0, Math.trunc(total) || 0);
  const parts = Array.from({ length: 4 }, () => Math.floor(whole / 4));
  return parts.map((part, index) => part + ([0, 3, 2, 1].indexOf(index) < whole % 4 ? 1 : 0));
}
