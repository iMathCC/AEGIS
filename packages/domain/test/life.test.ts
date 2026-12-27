import { describe, expect, it } from 'vitest';
import {
  assertImportLimits,
  assertSafeImportCell,
  computeFinanceSummary,
  computeHealthSummary,
  computeLifeIntegration,
  computeReadingSummary,
  computeTimeSummary,
  computeTrainingSummary,
  coverageReport,
  dedupeKeyFor,
  dedupeTimeIntervals,
  findDuplicates,
  LIFE_ALGORITHMS,
  MAX_IMPORT_ROWS,
  parseCsv,
  stableHash,
} from '../src/life';

const FROM = '2026-11-01';
const TO = '2026-11-30';

describe('camada de dados pessoais — domínio puro', () => {
  it('analisa CSV com aspas, CRLF, BOM e linhas vazias sem executar conteúdo', () => {
    const parsed = parseCsv(
      '\uFEFFdate,description,amount\r\n2026-11-01,"valor, com vírgula",120\r\n\r\n',
    );
    expect(parsed.headers).toEqual(['date', 'description', 'amount']);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]?.cells).toEqual(['2026-11-01', 'valor, com vírgula', '120']);
    expect(() => parseCsv('a,b\n1')).toThrow(/número de colunas/);
    expect(() => parseCsv('a,a\n1,2')).toThrow(/colunas repetidas/);
    expect(() => parseCsv('a\n"sem fecho')).toThrow(/aspas não fechadas/);
  });

  it('limita tamanho, linhas e prefixos potencialmente executáveis', () => {
    expect(() => assertImportLimits('x', MAX_IMPORT_ROWS + 1)).toThrow(/limitada/);
    expect(() => assertImportLimits('x'.repeat(12_001), 1)).toThrow(/bytes/);
    expect(() => assertSafeImportCell('=SUM(A1:A2)')).toThrow(/executável/);
    expect(() => assertSafeImportCell('@cmd')).toThrow(/executável/);
    expect(assertSafeImportCell('  texto  ')).toBe('texto');
    expect(stableHash('abc')).toBe(stableHash('abc'));
    expect(stableHash('abc')).not.toBe(stableHash('abd'));
  });

  it('deduplica por id externo primeiro e por critérios do domínio depois', () => {
    const external = dedupeKeyFor('finance_transactions', {
      externalId: 'banco-1',
      accountId: 'a',
      date: FROM,
    });
    expect(external).toBe('external:finance_transactions:banco-1');
    expect(dedupeKeyFor('finance_transactions', { externalId: null, accountId: 'a' })).not.toBe(
      external,
    );
    const duplicated = findDuplicates(
      [
        { externalId: 'banco-1', value: 1 },
        { externalId: null, value: 2 },
      ],
      [{ externalId: 'banco-1', value: 9 }],
      (row) => (row.externalId === null ? `domain:${row.value}` : `external:${row.externalId}`),
    );
    expect(duplicated.duplicates).toHaveLength(1);
    expect(duplicated.duplicates[0]?.matchedBy).toBe('external_id');
    expect(duplicated.unique).toHaveLength(1);
  });

  it('reporta cobertura sem transformar ausência em zero', () => {
    const report = coverageReport(FROM, '2026-11-03', [FROM, FROM, '2026-11-03']);
    expect(report.expectedDays).toBe(3);
    expect(report.daysWithRecords).toBe(2);
    expect(report.observationCount).toBe(3);
    expect(report.coverageRatio).toBeCloseTo(2 / 3);
    expect(report.limitations.join(' ')).toMatch(/Ausência de registro/);
    expect(() => coverageReport(TO, FROM, [])).toThrow();
  });

  it('exclui transferências e mantém patrimônio desconhecido quando não informado', () => {
    const result = computeFinanceSummary({
      from: FROM,
      to: TO,
      transactions: [
        { kind: 'income', amountCents: 10000, date: FROM, categoryId: null },
        { kind: 'expense', amountCents: 2500, date: '2026-11-02', categoryId: 'cat-1' },
        { kind: 'transfer', amountCents: 9000, date: '2026-11-02', categoryId: null },
      ],
      balanceItems: [],
      patrimonyAccountIds: [],
    });
    expect(result.incomeCents).toBe(10000);
    expect(result.expenseCents).toBe(2500);
    expect(result.netCents).toBe(7500);
    expect(result.transfersExcluded).toBe(1);
    expect(result.patrimonyCents).toBeNull();
    expect(result.algorithmVersion).toBe(LIFE_ALGORITHMS.finance);

    const enabledWithoutBalance = computeFinanceSummary({
      from: FROM,
      to: TO,
      transactions: [],
      balanceItems: [],
      patrimonyAccountIds: ['acc-1'],
    });
    expect(enabledWithoutBalance.patrimonyCents).toBeNull();
    expect(enabledWithoutBalance.limitations.join(' ')).toMatch(/composição informada/);

    const withBalance = computeFinanceSummary({
      from: FROM,
      to: TO,
      transactions: [],
      balanceItems: [
        {
          kind: 'asset',
          amountCents: 50000,
          date: TO,
          name: 'asset',
          accountId: null,
          currency: 'BRL',
        },
        {
          kind: 'debt',
          amountCents: 12000,
          date: TO,
          name: 'debt',
          accountId: null,
          currency: 'BRL',
        },
      ],
      patrimonyAccountIds: ['acc-1'],
    });
    expect(withBalance.patrimonyCents).toBe(38000);
  });

  it('resume saúde, treinamento, leitura e tempo com limites explícitos', () => {
    const health = computeHealthSummary(FROM, TO, [
      { metricKey: 'sleep_minutes', date: '2026-11-02', value: 480 },
      { metricKey: 'sleep_minutes', date: '2026-11-01', value: 420 },
    ]);
    expect(health.metrics[0]?.latestValue).toBe(480);
    expect(health.limitations.join(' ')).toMatch(/não medições clínicas/);

    const training = computeTrainingSummary(FROM, TO, [
      {
        activityType: 'walk',
        date: FROM,
        durationMinutes: 30,
        volume: null,
        distanceMeters: 2000,
        intensity: null,
      },
    ]);
    expect(training.durationMinutes).toBe(30);
    expect(training.weeksWithRecords).toBe(1);
    expect(training.limitations.join(' ')).toMatch(/Nenhuma recomendação médica/);

    const reading = computeReadingSummary(
      FROM,
      TO,
      [{ id: 'mat-1', status: 'finished', totalPages: 100 }],
      [{ materialId: 'mat-1', date: FROM, minutes: 20, pagesRead: 40 }],
      1,
    );
    expect(reading.finished).toBe(1);
    expect(reading.progressByMaterial[0]?.progressRatio).toBeCloseTo(0.4);

    const time = computeTimeSummary(
      FROM,
      TO,
      [
        {
          id: 'entry-1',
          date: FROM,
          durationMinutes: 60,
          startAt: '2026-11-01T09:00:00.000Z',
          endAt: '2026-11-01T10:00:00.000Z',
          projectId: 'proj-1',
          taskId: 'task-1',
          areaId: null,
        },
      ],
      [{ id: 'task-1', estimateMinutes: 90 }],
    );
    expect(time.observedMinutes).toBe(60);
    expect(time.differenceMinutes).toBe(-30);
    expect(time.byProject[0]?.minutes).toBe(60);
  });

  it('não soma o mesmo registro duas vezes e conta sobreposições sem apagar registros', () => {
    const base = {
      date: FROM,
      startAt: '2026-11-01T09:00:00.000Z',
      endAt: '2026-11-01T10:00:00.000Z',
      durationMinutes: 60,
      projectId: null,
      taskId: null,
      areaId: null,
    };
    const result = dedupeTimeIntervals([
      { ...base, id: 'a' },
      { ...base, id: 'a' },
      {
        ...base,
        id: 'c',
        startAt: '2026-11-01T09:30:00.000Z',
        endAt: '2026-11-01T10:30:00.000Z',
      },
    ]);
    expect(result.unique).toHaveLength(2);
    expect(result.duplicatesIgnored).toBe(1);
    expect(result.overlappingPairs).toBe(1);
  });

  describe('sobreposições de tempo com muitos registros', () => {
    const entry = (id: number, start: number | null, minutes: number) => {
      const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute)).toISOString();
      return {
        id: String(id),
        date: '2026-11-01',
        durationMinutes: minutes,
        startAt: start === null ? null : at(start),
        endAt: start === null ? null : at(start + minutes),
        projectId: null,
        taskId: null,
        areaId: null,
      };
    };

    it('conta o mesmo que a comparação de todos os pares', () => {
      let seed = 7;
      const random = (max: number) =>
        (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % max;
      for (let round = 0; round < 40; round += 1) {
        const entries = Array.from({ length: 30 }, (_, id) =>
          entry(id, random(6) === 0 ? null : random(40), 1 + random(12)),
        );
        let expected = 0;
        entries.forEach((a, i) =>
          entries.slice(i + 1).forEach((b) => {
            if (a.startAt === null || a.endAt === null || b.startAt === null || b.endAt === null)
              return;
            if (a.startAt < b.endAt && b.startAt < a.endAt) expected += 1;
          }),
        );
        expect(dedupeTimeIntervals(entries).overlappingPairs).toBe(expected);
      }
    });

    it('não compara todos os pares: lê cada horário poucas vezes', () => {
      let reads = 0;
      const entries = Array.from({ length: 5_000 }, (_, id) => {
        const base = entry(id, id * 20, 10);
        return Object.defineProperty({ ...base }, 'startAt', {
          get: () => {
            reads += 1;
            return base.startAt;
          },
        });
      });
      expect(dedupeTimeIntervals(entries).overlappingPairs).toBe(0);
      expect(reads).toBeLessThan(5_000 * 20);
    });
  });

  it('integra fontes sem afirmar causalidade nem tendência com poucos dados', () => {
    const result = computeLifeIntegration({
      from: FROM,
      to: TO,
      financeObservations: 2,
      healthObservations: 0,
      trainingObservations: 0,
      readingObservations: 0,
      timeObservations: 0,
      planningSources: ['planning'],
      intelligenceSources: [],
    });
    expect(result.sources).toEqual(['finance', 'planning']);
    expect(result.observationCount).toBe(2);
    expect(result.relations).toHaveLength(3);
    expect(result.coverage.coverageRatio).toBeNull();
    expect(result.limitations.join(' ')).toMatch(/nenhuma causalidade/);
    expect(result.limitations.join(' ')).toMatch(/Poucas observações/);
  });
});

describe('correções de cálculo de tempo e treino', () => {
  const entry = (
    id: string,
    extra: Partial<Parameters<typeof dedupeTimeIntervals>[0][number]> = {},
  ) => ({
    id,
    date: '2026-12-08',
    durationMinutes: 25,
    startAt: null,
    endAt: null,
    projectId: null,
    taskId: 'tarefa',
    areaId: null,
    ...extra,
  });

  it('dois registros iguais com ids diferentes somam; o mesmo id conta uma vez', () => {
    const interval = { startAt: '2026-12-08T10:00:00.000Z', endAt: '2026-12-08T10:25:00.000Z' };
    const result = computeTimeSummary(
      '2026-12-07',
      '2026-12-13',
      [entry('a'), entry('b'), entry('b'), entry('c', interval), entry('d', interval)],
      [],
    );
    expect(result.observedMinutes).toBe(100);
    expect(result.duplicateIntervalsIgnored).toBe(1);
    expect(result.overlappingPairs).toBe(1);
    expect(result.algorithmVersion).toBe('time-summary-v2');
  });

  it('a diferença compara só as tarefas com estimativa', () => {
    const result = computeTimeSummary(
      '2026-12-07',
      '2026-12-13',
      [
        entry('a'),
        entry('b', { taskId: null, durationMinutes: 300 }),
        entry('c', { taskId: 'livre' }),
      ],
      [
        { id: 'tarefa', estimateMinutes: 60 },
        { id: 'livre', estimateMinutes: null },
      ],
    );
    expect(result.observedMinutes).toBe(350);
    expect(result.estimatedMinutes).toBe(60);
    expect(result.differenceMinutes).toBe(-35);
  });

  it.each([
    ['2026-12-07', '2026-12-13', 1],
    ['2026-12-07', '2026-12-20', 0.5],
    ['2026-12-07', '2026-12-14', 0.5],
  ])('consistência de treino de %s a %s: %d', (from, to, expected) => {
    const session = {
      activityType: 'corrida',
      date: '2026-12-08',
      durationMinutes: 30,
      volume: null,
      distanceMeters: null,
      intensity: null,
    };
    const result = computeTrainingSummary(from, to, [session]);
    expect(result.consistencyRatio).toBe(expected);
    expect(result.algorithmVersion).toBe('training-summary-v2');
  });
});
