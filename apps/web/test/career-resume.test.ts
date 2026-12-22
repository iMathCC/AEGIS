import { describe, expect, it } from 'vitest';
import {
  buildResumeText,
  daysSinceLast,
  groupByYear,
  impactText,
  sortAchievements,
  type AchievementLike,
} from '../src/features/career/resume';

const a = (
  id: string,
  localDate: string,
  over: Partial<AchievementLike> = {},
): AchievementLike => ({
  id,
  kind: 'executed',
  title: `T${id}`,
  content: null,
  localDate,
  valueNum: null,
  unit: null,
  ...over,
});

describe('impactText', () => {
  it('formata número com unidade; sem número não há impacto', () => {
    expect(impactText(30, '%')).toBe('30 %');
    expect(impactText(1.5, 'mil usuários')).toBe('1,5 mil usuários');
    expect(impactText(12, null)).toBe('12');
    expect(impactText(12, '  ')).toBe('12');
    expect(impactText(null, '%')).toBeNull();
    expect(impactText(0, 'bugs')).toBe('0 bugs');
  });
});

describe('ordenação e agrupamento', () => {
  const items = [
    a('1', '2025-03-10'),
    a('2', '2026-01-05'),
    a('3', '2026-01-05'),
    a('4', '2025-12-01'),
  ];
  it('mais recentes primeiro, desempate estável por id', () => {
    expect(sortAchievements(items).map((i) => i.id)).toEqual(['3', '2', '4', '1']);
  });
  it('agrupa por ano, anos mais novos primeiro', () => {
    expect(groupByYear(items).map(([year, list]) => [year, list.map((i) => i.id)])).toEqual([
      ['2026', ['3', '2']],
      ['2025', ['4', '1']],
    ]);
  });
  it('não altera o array original', () => {
    const copy = [...items];
    sortAchievements(items);
    expect(items).toEqual(copy);
  });
});

describe('buildResumeText', () => {
  const items = [
    a('1', '2026-02-10', {
      title: 'Migrei o deploy',
      content: 'Reduzi o tempo\nde publicação',
      valueNum: 40,
      unit: '%',
      kind: 'confirmed_result',
    }),
    a('2', '2024-05-03', { title: 'Liderei o estágio' }),
  ];
  it('usa só as palavras do usuário, em marcadores e com impacto', () => {
    expect(buildResumeText(items)).toBe(
      '- Migrei o deploy (02/2026): Reduzi o tempo de publicação — impacto: 40 %\n- Liderei o estágio (05/2024)',
    );
  });
  it('filtra por ano inicial e por resultados confirmados', () => {
    expect(buildResumeText(items, { fromYear: 2025 })).toContain('Migrei');
    expect(buildResumeText(items, { fromYear: 2025 })).not.toContain('estágio');
    expect(buildResumeText(items, { confirmedOnly: true })).not.toContain('estágio');
  });
  it('lista vazia gera texto vazio, sem cabeçalhos inventados', () => {
    expect(buildResumeText([])).toBe('');
  });
});

describe('daysSinceLast', () => {
  it('conta dias desde a última; sem conquistas é nulo', () => {
    expect(daysSinceLast([a('1', '2026-12-10'), a('2', '2026-12-20')], '2026-12-22')).toBe(2);
    expect(daysSinceLast([a('1', '2026-12-22')], '2026-12-22')).toBe(0);
    expect(daysSinceLast([], '2026-12-22')).toBeNull();
  });
  it('data futura não gera número negativo', () => {
    expect(daysSinceLast([a('1', '2026-12-30')], '2026-12-22')).toBe(0);
  });
});
