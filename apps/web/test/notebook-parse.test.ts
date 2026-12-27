import { describe, expect, it } from 'vitest';
import { parseNotebook, shiftDate } from '../src/features/notebook/parse';

const TODAY = '2026-12-22';

describe('parseNotebook: datas', () => {
  it.each(['30/40 flexões', '15-20 agachamentos'])(
    'faixa no início da linha não é data: %s',
    (range) => {
      const r = parseNotebook(`20/12\n${range}\npeso 72,5`, TODAY);
      expect(r.entries.map((e) => e.date)).toEqual(['2026-12-20']);
      expect(JSON.stringify(r)).toContain(range.split(' ')[0]);
      expect(JSON.stringify(r)).not.toContain('não existe');
    },
  );

  it.each([
    '32/12 peso 72,5',
    '32/12/26 peso 72,5',
    'seg 32/12 peso 72,5',
    '12/25 peso 72,5',
    '12/25/2026 peso 72,5',
    '22/13 corrida 30min',
  ])('data digitada errado antes de um registro: usa hoje, com aviso: %s', (line) => {
    const r = parseNotebook(`20/12 sono 8h\n${line}\nagua 2L`, TODAY);
    expect(r.entries.map((e) => e.date)).toEqual(['2026-12-20', TODAY, TODAY]);
    const wrong = r.entries.find((e) => e.kind === 'training' || e.key === 'peso');
    expect(wrong?.doubts.join()).toContain('não existe');
    if (wrong?.kind === 'health') expect(wrong.value).toBe(72_500);
  });

  it.each(['- 21/12 peso 72,5', '• 21/12: peso 72,5', '* ontem peso 72,5', '– 21/12\npeso 72,5'])(
    'marcador de lista antes da data não esconde a data: %s',
    (line) => {
      const r = parseNotebook(`20/12 sono 8h\n${line}\nagua 2L`, TODAY);
      expect(r.entries.map((e) => e.date)).toEqual(['2026-12-20', '2026-12-21', '2026-12-21']);
      expect(r.entries[1]).toMatchObject({ key: 'peso', value: 72_500, doubts: [] });
    },
  );

  it('marcador de lista antes de data errada mantém o aviso', () => {
    const r = parseNotebook('20/12 sono 8h\n- 32/12 peso 72,5', TODAY);
    expect(r.entries[1]).toMatchObject({ date: TODAY, value: 72_500 });
    expect(r.entries[1]?.doubts.join()).toContain('não existe');
  });

  it.each([
    '- 10-12 agachamentos',
    '- 8/10 supino',
    '- 1.5 l de agua',
    '- 10-12 alongamento',
    '- 10-12 agachamentos, corrida 20min',
  ])('item de lista com quantidade continua no dia corrente: %s', (line) => {
    const r = parseNotebook(`20/12 sono 8h\n${line}\npeso 72,5`, TODAY);
    expect(new Set(r.entries.map((e) => e.date))).toEqual(new Set(['2026-12-20']));
  });

  it.each([
    '7/10 humor',
    '- 7/10 humor',
    '- 7/10 - humor',
    '7/10: humor',
    '8/10 energia',
    '4/5 humor',
    '7/10 humor, sono 7h',
  ])('nota de humor ou energia não é data: %s', (line) => {
    const r = parseNotebook(`20/12 agua 2L\n${line}\npeso 72,5`, TODAY);
    expect(new Set(r.entries.map((e) => e.date))).toEqual(new Set(['2026-12-20']));
    expect(r.entries.some((e) => e.kind === 'health' && /humor|energia/.test(e.key))).toBe(true);
  });

  it.each([
    '5/10/26 humor bom, sono 7h',
    '5/10/2026: humor',
    'seg 5/10 humor, sono 7h',
    '- 5/10/26 humor bom, sono 7h',
    '- seg 5/10 supino 3x10',
  ])('ano ou dia da semana confirma a data: %s', (line) => {
    const r = parseNotebook(`20/12 agua 2L\n${line}\npeso 72,5`, TODAY);
    const later = r.entries.filter((e) => e.kind === 'health' && e.key !== 'agua');
    expect(new Set(later.map((e) => e.date))).toEqual(new Set(['2026-10-05']));
    expect(later.some((e) => e.kind === 'health' && e.key === 'humor')).toBe(false);
  });

  it.each([
    '- 10-12-15 agachamentos',
    '10-12-15 agachamentos, corrida 20min',
    '- 8.10.12 rosca',
    '- 10/12/15 agachamentos, corrida 20min',
    '8/10/12 supino 40kg',
    '- 12-10-8 supino 40kg, corrida 20min',
  ])('série de repetições não é data: %s', (line) => {
    const r = parseNotebook(`20/12 sono 8h\n${line}\npeso 72,5`, TODAY);
    expect(new Set(r.entries.map((e) => e.date))).toEqual(new Set(['2026-12-20']));
  });

  it.each([
    ['05-01-24 peso 72,5', '2024-01-05'],
    ['05-01-24: peso 72,5', '2024-01-05'],
    ['21-12-8 h sono\npeso 72,5', '2026-12-21'],
    ['21-12-5 km corrida 30min\npeso 72,5', '2026-12-21'],
    ['05-01-24 corrida\npeso 72,5', '2024-01-05'],
    ['- 05.01.24\npeso 72,5', '2024-01-05'],
    ['21-12-26 supino 3x10\npeso 72,5', '2026-12-21'],
  ])('data com ano continua sendo data: %s', (text, date) => {
    const r = parseNotebook(`20/12 agua 2L\n${text}`, TODAY);
    const weight = r.entries.find((e) => e.kind === 'health' && e.key === 'peso');
    expect(weight).toMatchObject({ date, value: 72_500 });
  });

  it('data antes de humor com nota continua sendo data', () => {
    const r = parseNotebook('5/10 humor 7/10\n- 7/10 humor 8', TODAY);
    expect(r.entries.map((e) => e.date)).toEqual(['2026-10-05', '2026-10-07']);
  });

  it.each(['31/02 peso 72,5', '32/12: peso 72,5', '32/12\npeso 72,5'])(
    'data impossível segue avisada: %s',
    (text) => {
      expect(JSON.stringify(parseNotebook(text, TODAY))).toContain('não existe');
    },
  );

  it('usa hoje sem cabeçalho, entende ontem e datas com e sem ano', () => {
    const r = parseNotebook(
      'peso 72,5\nontem: sono 7h30\n20/12 agua 2L\n05/01/27 passos 8.500',
      TODAY,
    );
    const byKey = Object.fromEntries(
      r.entries.map((e) => [e.kind === 'health' ? e.key : 'x', e.date]),
    );
    expect(byKey).toMatchObject({
      peso: '2026-12-22',
      sono: '2026-12-21',
      agua: '2026-12-20',
      passos: '2027-01-05',
    });
  });
  it('data sem ano muito à frente pertence ao ano anterior', () => {
    const r = parseNotebook('28/12 peso 70', '2027-01-03');
    expect(r.entries[0]?.date).toBe('2026-12-28');
  });
  it('cabeçalho de dia vale para as linhas seguintes; dia da semana é ignorado', () => {
    const r = parseNotebook('Segunda 21/12\npeso 72\nsono 8h\nTerça 22/12\nagua 3L', TODAY);
    expect(r.entries.map((e) => e.date)).toEqual(['2026-12-21', '2026-12-21', '2026-12-22']);
  });
  it('data impossível não vira cabeçalho e o texto não some', () => {
    const r = parseNotebook('31/02 peso 72', TODAY);
    expect(r.entries.length + r.unrecognized.length).toBeGreaterThan(0);
    expect(r.entries.every((e) => e.date === TODAY)).toBe(true);
  });
  it('shiftDate atravessa meses e anos', () => {
    expect(shiftDate('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('parseNotebook: saúde', () => {
  const health = (text: string) => {
    const e = parseNotebook(text, TODAY).entries[0];
    return e?.kind === 'health' ? e : null;
  };
  it('peso vira gramas, aceita vírgula e ponto', () => {
    expect(health('Peso 72,5')).toMatchObject({ key: 'peso', value: 72500 });
    expect(health('peso: 80.25 kg')).toMatchObject({ key: 'peso', value: 80250 });
    expect(health('peso 5')).toBeNull();
  });
  it('sono em minutos para 7h30, 7:30, 7,5h e 450min', () => {
    for (const t of ['dormi 7h30', 'sono 7:30', 'sono 7,5h', 'sono 450 min'])
      expect(health(t)).toMatchObject({ key: 'sono', value: 450 });
  });
  it('água em ml para litros e ml', () => {
    expect(health('água 2,5L')).toMatchObject({ key: 'agua', value: 2500 });
    expect(health('agua 500ml')).toMatchObject({ key: 'agua', value: 500 });
  });
  it('passos com separador de milhar e frequência cardíaca plausível', () => {
    expect(health('passos 8.500')).toMatchObject({ key: 'passos', value: 8500 });
    expect(health('fc 58')).toMatchObject({ key: 'fc_repouso', value: 58 });
    expect(health('fc 9')).toBeNull();
  });
  it('humor /5 converte com aviso; fora da escala não é aceito', () => {
    expect(health('humor 4/5')).toMatchObject({ key: 'humor', value: 8 });
    expect(health('humor 4/5')?.warnings.length).toBe(1);
    expect(health('energia 7')).toMatchObject({ key: 'energia', value: 7 });
    expect(health('humor 11')).toBeNull();
  });
});

describe('parseNotebook: treino', () => {
  it('corrida com distância, duração e esforço', () => {
    const e = parseNotebook('Corrida 5km 30min rpe 7', TODAY).entries[0];
    expect(e).toMatchObject({
      kind: 'training',
      activityType: 'corrida',
      durationMinutes: 30,
      distanceMeters: 5000,
      intensity: 7,
    });
  });
  it('distância decimal e duração em horas', () => {
    const e = parseNotebook('bike 12,5km 1h15', TODAY).entries[0];
    expect(e).toMatchObject({ distanceMeters: 12500, durationMinutes: 75 });
  });
  it('musculação: junta exercícios do dia, soma volume e usa a duração solta', () => {
    const r = parseNotebook('22/12 - Supino 4x10 60kg, Remada 3x12 40kg, 50min', TODAY);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({
      kind: 'training',
      activityType: 'musculação',
      durationMinutes: 50,
      volume: 4 * 10 * 60 + 3 * 12 * 40,
    });
    expect(r.unrecognized).toEqual([]);
  });
  it('sem duração: mantém a sessão e avisa em vez de inventar', () => {
    const e = parseNotebook('Supino 3x8 50kg', TODAY).entries[0];
    expect(e).toMatchObject({ kind: 'training', durationMinutes: null });
    expect(e?.warnings.join(' ')).toMatch(/Duração/);
  });
  it('exercício sem carga fica fora do volume, com aviso', () => {
    const e = parseNotebook('Barra 3x8, Supino 3x10 40kg, 45min', TODAY).entries[0];
    expect(e).toMatchObject({ kind: 'training', volume: 1200 });
    expect(e?.warnings.join(' ')).toMatch(/carga/);
  });
});

describe('parseNotebook: robustez', () => {
  it('o que não é entendido é devolvido, não descartado', () => {
    const r = parseNotebook('comi pizza demais\npeso 72', TODAY);
    expect(r.unrecognized).toEqual([{ text: 'comi pizza demais', date: TODAY }]);
    expect(r.entries).toHaveLength(1);
  });
  it('entrada vazia, só espaços e linhas em branco não geram nada', () => {
    expect(parseNotebook('', TODAY)).toEqual({ entries: [], unrecognized: [] });
    expect(parseNotebook('  \n\n \t', TODAY)).toEqual({ entries: [], unrecognized: [] });
  });
  it('é determinístico e preserva a ordem', () => {
    const text = '21/12 peso 72\n22/12 agua 2L; sono 8h';
    expect(parseNotebook(text, TODAY)).toEqual(parseNotebook(text, TODAY));
    expect(parseNotebook(text, TODAY).entries.map((e) => e.sourceText)).toEqual([
      'peso 72',
      'agua 2L',
      'sono 8h',
    ]);
  });
  it('texto hostil muito longo termina rápido sem travar', () => {
    const started = Date.now();
    parseNotebook(`${'1/'.repeat(5000)}\n${'a, '.repeat(5000)}`, TODAY);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
