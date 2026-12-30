import { describe, expect, it } from 'vitest';
import { createHabitRequestSchema, saveTargetRequestSchema } from '../src';
import { trainingTags } from '../src/training-tags';

describe('etiquetas de treino', () => {
  it.each([
    ['Upper', ['upper']],
    ['lower + cardio', ['lower', 'cardio']],
    ['Treino de Pernas', ['lower', 'legs']],
    ['PUSH/pull', ['push', 'pull']],
    ['full body', ['full_body']],
    ['Full-Body', ['full_body']],
    ['Corpo inteiro', ['full_body']],
    ['Natação', ['cardio']],
    ['musculação', []],
    ['', []],
    // Palavra inteira: "supper" e "pullover" não são etiquetas.
    ['supper pullover', []],
  ])('%s', (text, tags) => {
    expect(trainingTags(text)).toEqual(tags);
  });
});

describe('contratos de meta e marcação automática', () => {
  const ok = (value: object) => saveTargetRequestSchema.safeParse(value).success;
  it('livros só por trimestre; estudo e treino só por mês', () => {
    expect(ok({ kind: 'books', period: '2027-T1', ref: '', target: 8 })).toBe(true);
    expect(ok({ kind: 'books', period: '2027-01', ref: '', target: 2 })).toBe(false);
    expect(ok({ kind: 'books', period: '2027-T5', ref: '', target: 2 })).toBe(false);
    expect(ok({ kind: 'training', period: '2027-01', ref: 'lower', target: 8 })).toBe(true);
    expect(ok({ kind: 'training', period: '2027-T1', ref: 'lower', target: 8 })).toBe(false);
    expect(ok({ kind: 'training', period: '2027-01', ref: 'yoga', target: 8 })).toBe(false);
    expect(ok({ kind: 'training', period: '2027-01', ref: 'lower', target: 32 })).toBe(false);
    expect(ok({ kind: 'study', period: '2027-01', ref: 'x', target: 60 })).toBe(false);
  });
  it('marcação por estudo exige minutos', () => {
    const habit = (auto: unknown) =>
      createHabitRequestSchema.safeParse({ name: 'A', auto }).success;
    expect(habit({ kind: 'study', ref: null, minutes: 25 })).toBe(true);
    expect(habit({ kind: 'study', ref: null, minutes: 0 })).toBe(false);
    expect(habit({ kind: 'training' })).toBe(true);
    expect(habit({ kind: 'reading' })).toBe(false);
  });
});
