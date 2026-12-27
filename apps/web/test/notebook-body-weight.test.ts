import { describe, expect, it } from 'vitest';
import { parseNotebook } from '../src/features/notebook/parse';

const TODAY = '2026-12-22';
const weights = (text: string) =>
  parseNotebook(text, TODAY).entries.flatMap((entry) =>
    entry.kind === 'health' && entry.key === 'peso' ? [entry] : [],
  );

describe('caderninho: peso corporal ou carga de exercício', () => {
  it.each([
    'peso 72,5',
    'Peso: 72,5 kg',
    'meu peso 72,5',
    'peso corporal 72,5kg',
    'peso em jejum 72,5',
    'peso ao acordar 72,5',
    '72,5 kg peso',
    '21/12 - Peso 72,5; Dormi 7h30; Água 2L; Humor 4/5',
    'Supino 4x10 60kg\npeso 72,5',
  ])('é peso corporal, sem pergunta: %s', (text) => {
    expect(weights(text)).toMatchObject([{ value: 72_500, doubts: [] }]);
  });

  it.each([
    'agachamento com peso 20kg',
    'peso 20kg no agachamento',
    'Supino peso 60kg',
    'flexões com peso 20 kg',
    'elevação lateral peso 20kg',
    'treino de pernas com peso 20kg',
  ])('carga de exercício não vira peso corporal: %s', (text) => {
    const { unrecognized } = parseNotebook(text, TODAY);
    expect(weights(text)).toEqual([]);
    expect(unrecognized).toEqual([{ text, date: TODAY }]);
  });

  it.each([
    'agachamento, peso 60kg',
    'Supino 4x10 60kg, peso 72,5',
    'corrida 5km 30min; peso 72,5',
    'colete com peso 20kg',
    'peso 20kg na mochila',
    'crossover, peso 20kg',
    'encolhimento; peso 30kg',
    'peso 20kg, bench press 12 reps',
    'peso 72,5 após corrida 30min',
    'peso depois da corrida 72,5',
    'peso antes da academia 72,5',
    'peso pós-treino 72,5',
    'peso semana passada 72,5',
  ])('na dúvida, pede confirmação: %s', (text) => {
    const found = weights(text);
    expect(found).toHaveLength(1);
    expect(found[0]?.doubts.join()).toMatch(/peso corporal/);
  });

  it('a dúvida do peso não atinge os outros registros da linha', () => {
    const { entries } = parseNotebook('corrida 5km 30min, sono 8h, peso 72,5', TODAY);
    expect(entries).toHaveLength(3);
    for (const entry of entries)
      expect(entry.doubts.length).toBe(entry.kind === 'health' && entry.key === 'peso' ? 1 : 0);
  });

  it('legumes não são leg press', () => {
    expect(weights('peso 72,5 com legumes')[0]?.doubts).toHaveLength(1);
  });

  it('texto hostil termina rápido', () => {
    const started = Date.now();
    parseNotebook(`peso 72 ${'1,'.repeat(230)}x`, TODAY);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
