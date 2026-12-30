import { describe, expect, it } from 'vitest';
import {
  estimatedFinish,
  materialProgress,
  orderShelf,
  readingPace,
  suggestsFinished,
  type MaterialLike,
} from '../src/features/reading/shelf';

const TODAY = '2026-12-22';
const book = (over: Partial<MaterialLike> = {}): MaterialLike => ({
  id: 'm1',
  status: 'reading',
  totalPages: 300,
  ...over,
});
const s = (date: string, pagesRead: number | null, minutes: number | null = null, id = 'm1') => ({
  materialId: id,
  date,
  minutes,
  pagesRead,
});

describe('materialProgress', () => {
  it('soma as páginas lidas antes na posição, mas não no ritmo', () => {
    const material = book({ pagesBefore: 100 });
    const sessions = [s('2026-12-21', 20)];
    expect(materialProgress(material, sessions)).toMatchObject({ pagesRead: 120, ratio: 0.4 });
    // O ritmo (readingPace) recebe só sessões: as páginas de antes não entram nele.
    expect(
      suggestsFinished(
        book({ pagesBefore: 300 }),
        materialProgress(book({ pagesBefore: 300 }), []),
      ),
    ).toBe(true);
  });

  it('soma só as sessões do material e acha a última data', () => {
    const p = materialProgress(book(), [
      s('2026-12-10', 30, 40),
      s('2026-12-20', 50, 60),
      s('2026-12-21', 999, 5, 'outro'),
    ]);
    expect(p).toMatchObject({ pagesRead: 80, sessions: 2, minutes: 100, lastDate: '2026-12-20' });
    expect(p.ratio).toBeCloseTo(80 / 300);
    expect(p.overTotal).toBe(false);
  });
  it('sem total de páginas o progresso é desconhecido, não zero', () => {
    expect(materialProgress(book({ totalPages: null }), [s('2026-12-10', 30)]).ratio).toBeNull();
  });
  it('sessões sem páginas não inventam progresso', () => {
    const p = materialProgress(book(), [s('2026-12-10', null, 30)]);
    expect(p).toMatchObject({ pagesRead: 0, minutes: 30, ratio: 0 });
  });
  it('passar do total trava a razão em 1 e sinaliza inconsistência', () => {
    const p = materialProgress(book({ totalPages: 100 }), [s('2026-12-10', 150)]);
    expect(p.ratio).toBe(1);
    expect(p.overTotal).toBe(true);
  });
  it('sem sessões: tudo vazio', () => {
    expect(materialProgress(book(), [])).toMatchObject({
      pagesRead: 0,
      sessions: 0,
      lastDate: null,
    });
  });
});

describe('suggestsFinished', () => {
  it('sugere concluir quando as páginas fecham o total e ainda não está concluído', () => {
    const m = book({ totalPages: 100 });
    expect(suggestsFinished(m, materialProgress(m, [s('2026-12-10', 100)]))).toBe(true);
    expect(suggestsFinished(m, materialProgress(m, [s('2026-12-10', 99)]))).toBe(false);
    const done = book({ totalPages: 100, status: 'finished' });
    expect(suggestsFinished(done, materialProgress(done, [s('2026-12-10', 100)]))).toBe(false);
    const open = book({ totalPages: null });
    expect(suggestsFinished(open, materialProgress(open, [s('2026-12-10', 500)]))).toBe(false);
  });
});

describe('ritmo e previsão', () => {
  const sessions = [s('2026-12-01', 28), s('2026-12-10', 28), s('2026-12-20', 28)];
  it('ritmo precisa de 3+ sessões com páginas na janela de 28 dias', () => {
    expect(readingPace(sessions.slice(0, 2), TODAY)).toBeNull();
    expect(
      readingPace([s('2026-10-01', 50), s('2026-10-02', 50), s('2026-10-03', 50)], TODAY),
    ).toBeNull();
    expect(readingPace([s('2026-12-01', null), ...sessions.slice(0, 2)], TODAY)).toBeNull();
    const pace = readingPace(sessions, TODAY);
    expect(pace?.pagesPerDay).toBeCloseTo(84 / 28);
    expect(pace?.pagesPerWeek).toBeCloseTo(21);
  });
  it('previsão: páginas restantes ÷ ritmo diário, só lendo e com total', () => {
    const m = book({ totalPages: 300 });
    const p = materialProgress(m, sessions);
    const pace = readingPace(sessions, TODAY);
    // restam 216 páginas a 3 páginas/dia = 72 dias
    expect(estimatedFinish(m, p, pace, TODAY)).toBe('2027-03-04');
    expect(estimatedFinish(m, p, null, TODAY)).toBeNull();
    expect(estimatedFinish(book({ status: 'paused' }), p, pace, TODAY)).toBeNull();
    expect(estimatedFinish(book({ totalPages: null }), p, pace, TODAY)).toBeNull();
    const done = book({ totalPages: 50 });
    expect(estimatedFinish(done, materialProgress(done, sessions), pace, TODAY)).toBeNull();
  });
});

describe('orderShelf', () => {
  it('lendo primeiro (mais recente antes), concluídos por último', () => {
    const items: MaterialLike[] = [
      { id: 'a', status: 'finished', totalPages: 10 },
      { id: 'b', status: 'reading', totalPages: 10 },
      { id: 'c', status: 'reading', totalPages: 10 },
      { id: 'd', status: 'planned', totalPages: 10 },
      { id: 'e', status: 'paused', totalPages: 10 },
    ];
    const sessions = [s('2026-12-01', 1, null, 'b'), s('2026-12-15', 1, null, 'c')];
    const sorted = orderShelf(items, (m) => materialProgress(m, sessions));
    expect(sorted.map((m) => m.id)).toEqual(['c', 'b', 'd', 'e', 'a']);
  });
});
