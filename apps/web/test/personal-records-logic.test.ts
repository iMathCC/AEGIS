import { describe, expect, it } from 'vitest';
import { attentionFor, orderPipeline } from '../src/features/career/pipeline';
import { dueNotes, nextReview, weeklyGoalProgress } from '../src/features/reading/review';

describe('revisão espaçada', () => {
  it('primeira revisão: lembrei vai a 1 dia, fácil a 3', () => {
    expect(nextReview(null, 'good', '2026-12-22')).toMatchObject({
      intervalDays: 1,
      dueOn: '2026-12-23',
      reviews: 1,
    });
    expect(nextReview(null, 'easy', '2026-12-22').intervalDays).toBe(3);
  });
  it('avança degraus, volta ao início ao esquecer e trava no teto', () => {
    const s = { intervalDays: 7, dueOn: '2026-12-22', reviews: 3, lastReviewedOn: '2026-12-15' };
    expect(nextReview(s, 'good', '2026-12-22').intervalDays).toBe(14);
    expect(nextReview(s, 'easy', '2026-12-22').intervalDays).toBe(30);
    expect(nextReview(s, 'again', '2026-12-22')).toMatchObject({ intervalDays: 1, reviews: 4 });
    expect(nextReview({ ...s, intervalDays: 120 }, 'easy', '2026-12-22').intervalDays).toBe(120);
  });
  it('lista só o que venceu; nunca revisadas esperam um dia', () => {
    const notes = [
      { id: 'a', date: '2026-12-22' },
      { id: 'b', date: '2026-12-20' },
      { id: 'c', date: '2026-12-01' },
      { id: 'd', date: '2026-12-01' },
    ];
    const states = new Map([
      ['c', { intervalDays: 7, dueOn: '2026-12-25', reviews: 1, lastReviewedOn: '2026-12-18' }],
      ['d', { intervalDays: 7, dueOn: '2026-12-21', reviews: 1, lastReviewedOn: '2026-12-14' }],
    ]);
    expect(dueNotes(notes, states, '2026-12-22').map((n) => n.id)).toEqual(['b', 'd']);
  });
});

describe('meta semanal de leitura', () => {
  it('soma a semana de segunda até hoje e limita a razão a 1', () => {
    const sessions = [
      { materialId: 'm', date: '2026-12-20', minutes: null, pagesRead: 50 },
      { materialId: 'm', date: '2026-12-21', minutes: null, pagesRead: 30 },
      { materialId: 'm', date: '2026-12-22', minutes: null, pagesRead: 40 },
    ];
    // 22/12/2026 é terça: a semana começa em 21/12
    const p = weeklyGoalProgress(sessions, 50, '2026-12-22');
    expect(p).toMatchObject({ weekStart: '2026-12-21', pages: 70, ratio: 1 });
  });
});

describe('pipeline de oportunidades', () => {
  const base = { appliedOn: null, nextStepOn: null };
  it('alerta atrasada, próxima e parada; encerrada nunca', () => {
    expect(
      attentionFor({ ...base, stage: 'entrevista', nextStepOn: '2026-12-20' }, '2026-12-22'),
    ).toBe('overdue');
    expect(
      attentionFor({ ...base, stage: 'entrevista', nextStepOn: '2026-12-24' }, '2026-12-22'),
    ).toBe('soon');
    expect(
      attentionFor({ ...base, stage: 'entrevista', nextStepOn: '2027-01-30' }, '2026-12-22'),
    ).toBeNull();
    expect(
      attentionFor({ ...base, stage: 'candidatado', appliedOn: '2026-12-01' }, '2026-12-22'),
    ).toBe('stale');
    expect(
      attentionFor({ ...base, stage: 'encerrada', nextStepOn: '2026-01-01' }, '2026-12-22'),
    ).toBeNull();
  });
  it('ordena por etapa e depois por próximo passo', () => {
    const list = [
      { ...base, stage: 'encerrada' as const },
      { ...base, stage: 'interesse' as const },
      { ...base, stage: 'proposta' as const },
    ];
    expect(orderPipeline(list).map((i) => i.stage)).toEqual(['proposta', 'interesse', 'encerrada']);
  });
});
