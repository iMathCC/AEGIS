import { describe, expect, it } from 'vitest';
import { lifeSignals } from '../src/features/today/life-today';

const base = {
  today: '2026-12-22',
  notes: [],
  reviewStates: new Map(),
  opportunities: [],
  budgets: [],
};

describe('sinais das áreas da vida no Hoje', () => {
  it('sem pendências não há sinais', () => {
    expect(lifeSignals(base)).toEqual([]);
  });
  it('orçamento estourado, risco, carreira e revisão aparecem com destino', () => {
    const signals = lifeSignals({
      ...base,
      budgets: [
        { level: 'over', atRisk: true },
        { level: 'warning', atRisk: false },
        { level: 'ok', atRisk: true },
        { level: 'ok', atRisk: false },
      ],
      opportunities: [
        { stage: 'entrevista', appliedOn: null, nextStepOn: '2026-12-20' },
        { stage: 'encerrada', appliedOn: null, nextStepOn: '2026-12-20' },
      ],
      notes: [{ id: 'n1', date: '2026-12-01' }],
    });
    expect(signals.map((s) => [s.id, s.to])).toEqual([
      ['budget-over', '/financas'],
      ['budget-risk', '/financas'],
      ['career-next', '/carreira'],
      ['reading-review', '/conhecimento'],
    ]);
    expect(signals[0]?.text).toBe('1 orçamento estourado neste mês');
    expect(signals[1]?.text).toContain('2 orçamentos');
    expect(signals[2]?.text).toContain('1 oportunidade');
  });
});

describe('lembrete de backup no Hoje', () => {
  it('avisa quando nunca exportou ou passou de 30 dias; calado antes disso', () => {
    const at = (backupAgeDays: number | null) =>
      lifeSignals({ ...base, backupAgeDays }).find((s) => s.id === 'backup');
    expect(at(null)?.text).toContain('ainda não exportou');
    expect(at(30)?.text).toBe('Último backup há 30 dias');
    expect(at(29)).toBeUndefined();
    expect(at(0)).toBeUndefined();
    expect(at(30)?.to).toBe('/configuracoes');
    expect(lifeSignals(base).find((s) => s.id === 'backup')).toBeUndefined();
  });
});
