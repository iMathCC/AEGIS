import { describe, expect, it } from 'vitest';
import { parseNotebook } from '../src/features/notebook/parse';

const TODAY = '2026-12-22';
const parse = (text: string) => parseNotebook(text, TODAY);
const training = (text: string) => {
  const entry = parse(text).entries[0];
  if (entry?.kind !== 'training') throw new Error(`sem treino: ${text}`);
  return entry;
};

describe('caderninho: metros, quilômetros, minutos e datas', () => {
  it.each([
    ['5.5 km corrida 30min', 5500, 30],
    ['5,5 km corrida 30min', 5500, 30],
    ['10.5km corrida 1h', 10500, 60],
    ['corrida 5.5km 30 min', 5500, 30],
    ['natação 1000m 40min', 1000, 40],
    ['natação 1.500 m 40min', 1500, 40],
    ['natação 1,500 m 40min', 1500, 40],
    ['1.500 m natação 40min', 1500, 40],
    ['corrida 400 m 2min', 400, 2],
    ['corrida 800 metros 1h15m', 800, 75],
  ])('%s: sem dúvida', (text, meters, minutes) => {
    expect(training(text)).toMatchObject({
      date: TODAY,
      distanceMeters: meters,
      durationMinutes: minutes,
      doubts: [],
    });
  });

  it.each([
    ['natação 1000m', 1000],
    ['corrida 400 m', 400],
  ])('%s: metros, nunca minutos', (text, meters) => {
    expect(training(text)).toMatchObject({ distanceMeters: meters, durationMinutes: null });
  });

  it('"30m" em atividade de distância pergunta em vez de adivinhar', () => {
    const entry = training('corrida 30m');
    expect(entry).toMatchObject({ distanceMeters: null, durationMinutes: null });
    expect(entry.doubts.join()).toMatch(/minutos ou metros/);
  });

  it('"m" continua sendo minuto onde não há distância', () => {
    expect(training('yoga 40m')).toMatchObject({ durationMinutes: 40, doubts: [] });
    expect(training('Supino 3x10 40kg, 50m')).toMatchObject({ durationMinutes: 50 });
  });

  it.each(['corrida 1.500 km 30min', 'natação 4x100m 20min'])('%s pede confirmação', (text) => {
    expect(training(text).doubts).not.toEqual([]);
  });
});

describe('caderninho: datas duvidosas', () => {
  it('data com ponto e sem separador pede confirmação; com separador, não', () => {
    expect(training('5.5 corrida 30min')).toMatchObject({ date: '2026-05-05' });
    expect(training('5.5 corrida 30min').doubts).not.toEqual([]);
    expect(training('21.12: corrida 30min')).toMatchObject({ date: '2026-12-21', doubts: [] });
    expect(training('21/12 corrida 30min')).toMatchObject({ date: '2026-12-21', doubts: [] });
  });

  it.each(['29/02 corrida 30min', '25/12/2026 corrida 30min', 'AEGIS-TREINO\ndata: 16/12/2099'])(
    '%s pede confirmação',
    (text) => expect(training(text).doubts).not.toEqual([]),
  );
});

describe('caderninho: saúde', () => {
  const health = (text: string) => parse(text).entries[0];
  it.each(['dormi 23:30 às 7:00', 'dormi das 23h30 até 7h', 'sono 23:30 - 07:00'])('%s', (text) =>
    expect(health(text)).toMatchObject({ key: 'sono', value: 450, doubts: [] }),
  );
  it('valores que não fecham não são inventados', () => {
    expect(parse('peso 1.234')).toMatchObject({ entries: [], unrecognized: [{}] });
    expect(health('dormi 23:30')).toMatchObject({ doubts: [expect.any(String)] });
    expect(health('água 2.500 ml')).toMatchObject({ value: 2500 });
  });
});

describe('abreviação de km', () => {
  it('"5k" é distância', () => {
    const entry = parseNotebook('corrida 5k 25min', '2026-12-26').entries[0];
    expect(entry).toMatchObject({ distanceMeters: 5000, durationMinutes: 25, doubts: [] });
  });
});

describe('linha longa demais', () => {
  it.each(['1'.repeat(19_000), 'AEGIS-TREINO\n1. Supino: ' + '1'.repeat(19_000)])(
    'não trava a tela e aparece como não entendida',
    (text) => {
      const started = performance.now();
      const result = parseNotebook(`peso 72\n${text}`, '2026-12-26');
      expect(performance.now() - started).toBeLessThan(500);
      expect(result.entries).toContainEqual(
        expect.objectContaining({ kind: 'health', value: 72_000 }),
      );
      expect(result.unrecognized.some((item) => item.text.endsWith('…'))).toBe(true);
    },
  );
});
