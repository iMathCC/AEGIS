import { describe, expect, it } from 'vitest';
import { AEGIS_TRAINING_PROMPT } from '../src/features/notebook/aegis-format';
import { parseNotebook } from '../src/features/notebook/parse';

const TODAY = '2026-12-23';
const BLOCK = `AEGIS-TREINO
data: 16/12/2026
tipo: Legs
duracao: 01:30
1. Abdutora: 45x8/9, 45x8
2. Agachamento: 110x6, 114x4
3. Stiff: 122x4, 122x6
4. Leg press: 230x8, 240x6
5. Mesa flexora: 55x6, 55x5?
obs: 2 tempos`;

describe('formato AEGIS-TREINO', () => {
  const result = parseNotebook(BLOCK, TODAY);
  const entry = result.entries[0];

  it('lê data, tipo, duração (hh:mm) e monta a anotação', () => {
    expect(result.entries).toHaveLength(1);
    expect(entry).toMatchObject({
      kind: 'training',
      date: '2026-12-16',
      activityType: 'Legs',
      durationMinutes: 90,
    });
    expect(entry?.kind === 'training' && entry.note).toContain('2. Agachamento: 110x6, 114x4');
    expect(entry?.kind === 'training' && entry.note).toContain('obs: 2 tempos');
  });

  it('faixa 8/9 vale o menor valor no volume; só a incerteza (?) gera aviso', () => {
    // 45x8(8/9) + 45x8 + 110x6 + 114x4 + 122x4 + 122x6 + 230x8 + 240x6 + 55x6 + 55x5
    const expected = 360 + 360 + 660 + 456 + 488 + 732 + 1840 + 1440 + 330 + 275;
    expect(entry?.kind === 'training' && entry.volume).toBe(expected);
    const warnings = entry?.kind === 'training' ? entry.warnings.join(' | ') : '';
    expect(warnings).not.toContain('8/9');
    expect(warnings).toContain('incerta');
  });

  it('mantém o interpretador de texto livre para o que está fora do bloco', () => {
    const mixed = parseNotebook(`22/12 - Peso 72,5\n${BLOCK}`, TODAY);
    expect(mixed.entries.some((e) => e.kind === 'health')).toBe(true);
    expect(mixed.entries.some((e) => e.kind === 'training' && e.activityType === 'Legs')).toBe(
      true,
    );
  });

  it('vários blocos viram várias sessões', () => {
    const two = parseNotebook(
      `${BLOCK}\n\nAEGIS-TREINO\ndata: 18/12/2026\ntipo: Peito\nduracao: 75\n1. Supino: 60x10`,
      TODAY,
    );
    expect(two.entries.filter((e) => e.kind === 'training')).toHaveLength(2);
  });

  it('faixa invertida não entra no volume e avisa', () => {
    const r = parseNotebook('AEGIS-TREINO\nduracao: 60\n1. Supino: 60x9/8', TODAY);
    const e = r.entries[0];
    expect(e?.kind === 'training' && e.volume).toBe(0);
    expect(e?.kind === 'training' && e.warnings.join(' ')).toContain('faixa invertida');
  });

  it('formatos de duração e data alternativos', () => {
    const r = parseNotebook(
      'aegis-treino\ndata: 2026-12-18\nduracao: 1h30\n1. Supino: 60,5 kg x 10',
      TODAY,
    );
    expect(r.entries[0]).toMatchObject({ date: '2026-12-18', durationMinutes: 90, volume: 605 });
  });

  it('falhas viram avisos, nunca valores inventados', () => {
    const r = parseNotebook(
      'AEGIS-TREINO\ndata: 31/02/2026\n1. ilegível?: 45x8\nlixo qualquer\n2. Remada: abc',
      TODAY,
    );
    const e = r.entries[0];
    expect(e?.kind === 'training' && e.date).toBe(TODAY);
    expect(e?.kind === 'training' && e.durationMinutes).toBeNull();
    const w = e?.kind === 'training' ? [...e.doubts, ...e.warnings].join(' | ') : '';
    expect(w).toContain('Data');
    expect(w).toContain('ilegível');
    expect(w).toContain('Linha não entendida');
    expect(w).toContain('não entendida');
    expect(w).toContain('Duração');
  });

  it('é determinístico e o prompt descreve o mesmo cabeçalho', () => {
    expect(parseNotebook(BLOCK, TODAY)).toEqual(parseNotebook(BLOCK, TODAY));
    expect(AEGIS_TRAINING_PROMPT).toContain('AEGIS-TREINO');
    expect(AEGIS_TRAINING_PROMPT).toContain('duracao: HH:MM');
  });
});
