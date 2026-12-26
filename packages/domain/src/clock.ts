/** Relógio injetável: testes nunca dependem do fuso ou da hora do servidor. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};
