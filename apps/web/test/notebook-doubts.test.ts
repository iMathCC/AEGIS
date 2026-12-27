import { describe, expect, it } from 'vitest';
import { parseNotebook } from '../src/features/notebook/parse';

const TODAY = '2026-12-22';
const doubtsOf = (text: string) =>
  parseNotebook(text, TODAY).entries.map((e) => e.doubts.join(' '));

describe('caderninho: data ou faixa de repetições', () => {
  it.each([
    '8-10 agachamentos, corrida 20min',
    '8-10 agachamentos\ncorrida 20min',
    '8-10: agachamentos\ncorrida 20min',
    'supino\n8-10\ncorrida 20min',
    '8/10 flexões\npeso 72,5',
    '- 10-12 agachamentos, corrida 20min',
    '- 10-12 agachamentos\ncorrida 20min',
    '- 10-12-20 abdominais\ncorrida 20min',
    '10-12-15 agachamentos, corrida 20min',
    '10/12 treino leve, corrida 20min',
    '8-10 agachamentos com peso 20kg, corrida 20min',
    '8-10 peso morto 60kg, corrida 20min',
    '- 8-10 peso morto 60kg, corrida 20min',
    '8-10 polichinelos corrida 20min',
    '8/10: agachamentos, corrida 20min',
    '8/10 - flexões, corrida 20min',
    '8.10: agachamentos, corrida 20min',
    'supino\n8/10\ncorrida 20min',
    '1- 21/12 peso 72,5',
    '1 - 21/12 peso 72,5',
    '21 / 12 peso 72,5',
    '21–12 peso 72,5',
    '(21/12) peso 72,5',
    '-21/12 peso 72,5',
    '1. 21/12 peso 72,5',
    '2) 21/12 peso 72,5',
    '21-12-8 peso 72,5',
  ])('pede confirmação: %s', (text) => {
    const doubts = doubtsOf(text);
    expect(doubts.length).toBeGreaterThan(0);
    for (const doubt of doubts) expect(doubt).toMatch(/pode ser uma data/);
  });

  it('a dúvida também cobre os exercícios que formam a sessão do dia', () => {
    const [entry] = parseNotebook('8-10 aquecimento\nSupino 3x10 40kg, 50min', TODAY).entries;
    expect(entry).toMatchObject({ kind: 'training', durationMinutes: 50 });
    expect(entry?.doubts.join()).toMatch(/pode ser uma data/);
  });

  it('data impossível lida como quantidade só deixa em dúvida a própria linha', () => {
    expect(
      doubtsOf('32/12 5km 30min\npeso 72,5')
        .map((d) => d !== '')
        .sort(),
    ).toEqual([false, true]);
  });

  it('nota seguida de outro texto pode ser data', () => {
    expect(doubtsOf('5/10 humor bom')[0]).toMatch(/pode ser uma data/);
    expect(doubtsOf('5/10 humor')).toEqual(['']);
  });

  it('peso morto é exercício, não peso corporal', () => {
    const result = parseNotebook('peso morto 60kg', TODAY);
    expect(result.entries).toEqual([]);
    expect(result.unrecognized).toHaveLength(1);
  });

  it('data recente com ano é clara mesmo na virada do ano', () => {
    const { entries } = parseNotebook('28/12/26 treino A, corrida 20min', '2027-01-03');
    expect(entries).toMatchObject([{ date: '2026-12-28', doubts: [] }]);
  });

  it('a próxima data clara encerra a dúvida', () => {
    expect(doubtsOf('8-10 agachamentos\n21/12 peso 72,5')).toEqual(['']);
  });

  it.each([
    '21/12 peso 72,5',
    '- 21/12 peso 72,5',
    '21/12\npeso 72,5',
    '21/12 - treino A\nCorrida 5km 30min',
    '22/12 - Supino 4x10 60kg, Remada 3x12 40kg, 50min',
    '22/12 Supino 4x10 60kg, 50min',
    '21-12-26 treino A\npeso 72,5',
    '21/12/2026 treino A\npeso 72,5',
    'seg 21/12 treino A\npeso 72,5',
    'ontem treino A\npeso 72,5',
    '20/12 sono 8h\n15-20 agachamentos\npeso 72,5',
    'Peso 72,5; Humor 4/5',
    '10/12 peso 72,5',
    '7/10 humor; 8/10 energia',
    '7/10 humor, peso 72,5',
  ])('data clara continua sem pergunta: %s', (text) => {
    const doubts = doubtsOf(text);
    expect(doubts.length).toBeGreaterThan(0);
    expect(doubts.join('')).toBe('');
  });
});
