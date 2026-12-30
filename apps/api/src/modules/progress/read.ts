import { sql } from 'drizzle-orm';
import {
  PROGRESS_ALGORITHM,
  PROGRESS_MIN_DAYS,
  periodRange,
  projectBooks,
  quarterOf,
  targetOutlook,
  addLocalDays,
  type PeriodRange,
} from '@personal-os/domain';
import {
  TRAINING_TAG_LABEL,
  trainingTags,
  type EvidenceDto,
  type MonthReviewDto,
  type ProgressMonthDto,
  type ProgressYearDto,
  type TargetDto,
  type TrainingTag,
} from '@personal-os/shared';
import { getHabitsYear } from '../habits/service';
import { todayFor, type DeclaredContext } from '../operations/declared';

const MONTH_LIMITATIONS = [
  `A projeção mantém o ritmo do período até hoje e só aparece depois de ${PROGRESS_MIN_DAYS} dias. É estimativa, não garantia.`,
  'Estudo sem matéria escolhida soma todas as matérias que não têm meta própria no mês.',
  'Treino conta dias com a etiqueta, não sessões; Legs também conta como Lower.',
  'Livros contam pela data de conclusão. Concluídos sem data não entram; informe-a na página Leitura.',
];

const YEAR_LIMITATIONS = [
  'Esforço e resultado aparecem lado a lado, mas um não prova o outro.',
  'A projeção de livros compara o que foi lido com o que o plano previa para hoje e só aparece depois de quatro semanas.',
  'A nota de um mês ainda aberto pode mudar.',
];

interface TargetRow {
  period: string;
  kind: 'study' | 'training' | 'books';
  ref: string;
  target: number;
  originalTarget: number;
  version: number;
  courseTitle: string | null;
}

async function loadTargets(ctx: DeclaredContext, from: string, to: string): Promise<TargetRow[]> {
  return (await ctx.db.all(sql`
    SELECT t.period, t.kind, t.ref, t.target, t.original_target AS "originalTarget", t.version,
      c.title AS "courseTitle"
    FROM period_targets t LEFT JOIN courses c ON c.id = t.ref
    WHERE t.period >= ${from} AND t.period <= ${to} AND t.target > 0
    ORDER BY t.kind, c.title, t.ref LIMIT 200
  `)) as TargetRow[];
}

/** Minutos por curso no intervalo; a chave vazia reúne sessões sem curso. */
async function studyMinutes(ctx: DeclaredContext, range: PeriodRange) {
  const rows = (await ctx.db.all(sql`
    SELECT COALESCE(course_id, '') AS "courseId", SUM(duration_minutes) AS "minutes"
    FROM study_sessions
    WHERE deleted_at IS NULL AND local_date >= ${range.from} AND local_date <= ${range.to}
    GROUP BY course_id LIMIT 500
  `)) as Array<{ courseId: string; minutes: number }>;
  return new Map(rows.map((row) => [row.courseId, Number(row.minutes)]));
}

async function trainingDays(ctx: DeclaredContext, range: PeriodRange) {
  const rows = (await ctx.db.all(sql`
    SELECT DISTINCT date, activity_type AS "activity" FROM training_sessions
    WHERE status = 'active' AND date >= ${range.from} AND date <= ${range.to} LIMIT 2000
  `)) as Array<{ date: string; activity: string }>;
  const days = new Map<TrainingTag, Set<string>>();
  for (const { date, activity } of rows) {
    for (const tag of trainingTags(activity)) {
      const set = days.get(tag) ?? new Set<string>();
      days.set(tag, set.add(date));
    }
  }
  return days;
}

async function finishedBooks(ctx: DeclaredContext, range: PeriodRange) {
  return (await ctx.db.all(sql`
    SELECT finished_on AS "date", total_pages AS "pages" FROM reading_materials
    WHERE status = 'active' AND kind = 'book' AND reading_status = 'finished'
      AND finished_on >= ${range.from} AND finished_on <= ${range.to} LIMIT 500
  `)) as Array<{ date: string; pages: number | null }>;
}

/** Fração lida dos livros em andamento, só com total de páginas; cada um vale no máximo 0,99. */
async function booksInProgress(ctx: DeclaredContext): Promise<number> {
  const rows = (await ctx.db.all(sql`
    SELECT m.total_pages AS "pages", m.pages_before + COALESCE(SUM(s.pages_read), 0) AS "read"
    FROM reading_materials m
    LEFT JOIN reading_sessions s ON s.material_id = m.id AND s.status = 'active'
    WHERE m.status = 'active' AND m.kind = 'book' AND m.reading_status = 'reading'
      AND m.total_pages IS NOT NULL
    GROUP BY m.id LIMIT 100
  `)) as Array<{ pages: number; read: number }>;
  const sum = rows.reduce((total, row) => total + Math.min(0.99, row.read / row.pages), 0);
  return Math.round(sum * 100) / 100;
}

function toTarget(row: TargetRow, label: string, value: number, today: string): TargetDto {
  const range = periodRange(row.period);
  const outlook = targetOutlook(value, row.target, range, today);
  return {
    kind: row.kind,
    period: row.period,
    ref: row.ref,
    label,
    target: row.target,
    changedFrom: row.originalTarget === row.target ? null : row.originalTarget,
    version: row.version,
    value,
    ...outlook,
    projected: outlook.projected === null ? null : Math.round(outlook.projected * 10) / 10,
  };
}

async function loadEvidence(ctx: DeclaredContext, range: PeriodRange): Promise<EvidenceDto[]> {
  return (await ctx.db.all(sql`
    SELECT e.id, e.habit_id AS "habitId", h.name AS "habitName", e.local_date AS "date",
      e.content AS "text", e.version
    FROM habit_evidence e INNER JOIN habits h ON h.id = e.habit_id
    WHERE e.status = 'active' AND e.local_date >= ${range.from} AND e.local_date <= ${range.to}
    ORDER BY e.local_date DESC, e.id DESC LIMIT 200
  `)) as EvidenceDto[];
}

async function loadReviews(ctx: DeclaredContext, months: readonly [string, string]) {
  const rows = (await ctx.db.all(sql`
    SELECT month, worked, hindered, change_text AS "change", version FROM month_reviews
    WHERE month = ${months[0]} OR month = ${months[1]} LIMIT 2
  `)) as Array<MonthReviewDto & { month: string }>;
  return new Map(rows.map(({ month, ...review }) => [month, review]));
}

function studyValue(row: TargetRow, targets: readonly TargetRow[], minutes: Map<string, number>) {
  if (row.ref !== '') return minutes.get(row.ref) ?? 0;
  const own = new Set(targets.filter((t) => t.kind === 'study' && t.ref !== '').map((t) => t.ref));
  let total = 0;
  for (const [course, value] of minutes) if (!own.has(course)) total += value;
  return total;
}

function weeklyPages(
  target: TargetDto | null,
  partial: number,
  finished: ReadonlyArray<{ pages: number | null }>,
): number | null {
  if (target?.remaining === null || target === null) return null;
  const known = finished.flatMap((book) => (book.pages === null ? [] : [book.pages]));
  if (known.length === 0) return null;
  const average = known.reduce((sum, pages) => sum + pages, 0) / known.length;
  const missing = Math.max(0, target.remaining - partial);
  return Math.ceil((missing * average * 7) / target.daysLeft);
}

export async function getProgressMonth(
  ctx: DeclaredContext,
  month: string,
): Promise<ProgressMonthDto> {
  const today = todayFor(ctx);
  const range = periodRange(month);
  const quarter = quarterOf(month);
  const quarterRange = periodRange(quarter);
  const previous = addLocalDays(range.from, -1).slice(0, 7);
  const [monthTargets, quarterTargets, minutes, training, books, partial, reviews, evidence] =
    await Promise.all([
      loadTargets(ctx, month, month),
      loadTargets(ctx, quarter, quarter),
      studyMinutes(ctx, range),
      trainingDays(ctx, range),
      finishedBooks(ctx, quarterRange),
      booksInProgress(ctx),
      loadReviews(ctx, [month, previous]),
      loadEvidence(ctx, range),
    ]);
  const targets = monthTargets.map((row) =>
    row.kind === 'study'
      ? toTarget(
          row,
          row.ref === '' ? 'Estudo' : (row.courseTitle ?? 'Curso removido'),
          studyValue(row, monthTargets, minutes),
          today,
        )
      : toTarget(
          row,
          TRAINING_TAG_LABEL[row.ref as TrainingTag] ?? row.ref,
          training.get(row.ref as TrainingTag)?.size ?? 0,
          today,
        ),
  );
  const quota = quarterTargets[0];
  // Livro em andamento só pesa enquanto o trimestre está aberto.
  const open = today >= quarterRange.from && today <= quarterRange.to;
  const inProgress = open ? partial : 0;
  const target = quota === undefined ? null : toTarget(quota, 'Livros', books.length, today);
  const change = reviews.get(previous)?.change ?? '';
  return {
    algorithm: PROGRESS_ALGORITHM,
    month,
    today,
    targets,
    books: {
      quarter,
      finished: books.length,
      partial: inProgress,
      target,
      pagesPerWeek: open ? weeklyPages(target, inProgress, books) : null,
    },
    review: reviews.get(month) ?? null,
    previousChange: change === '' ? null : change,
    evidence,
    limitations: MONTH_LIMITATIONS,
  };
}

export async function getProgressYear(
  ctx: DeclaredContext,
  year: string,
): Promise<ProgressYearDto> {
  const today = todayFor(ctx);
  const range = { from: `${year}-01-01`, to: `${year}-12-31` };
  const before = String(Number(year) - 1);
  const [habits, targets, books, partial, previous, evidence] = await Promise.all([
    getHabitsYear(ctx, year),
    loadTargets(ctx, `${year}-T1`, `${year}-T4`),
    finishedBooks(ctx, range),
    booksInProgress(ctx),
    finishedBooks(ctx, { from: `${before}-01-01`, to: `${before}-12-31` }),
    loadEvidence(ctx, range),
  ]);
  const finished = Array.from(
    { length: 12 },
    (_, index) => books.filter((book) => Number(book.date.slice(5, 7)) === index + 1).length,
  );
  const quarters = [1, 2, 3, 4].map((number) => {
    const quarter = `${year}-T${number}`;
    const row = targets.find((target) => target.period === quarter);
    return { quarter, target: row?.target ?? 0, version: row?.version ?? null };
  });
  const inProgress = today.slice(0, 4) === year ? partial : 0;
  const projected = projectBooks(
    books.length + inProgress,
    quarters.map((quarter) => quarter.target),
    year,
    today,
  );
  return {
    algorithm: PROGRESS_ALGORITHM,
    year,
    today,
    months: habits.months,
    habits: habits.habits.map((habit) => ({
      ...habit,
      evidence: evidence.find((item) => item.habitId === habit.id) ?? null,
    })),
    books: {
      finished,
      partial: inProgress,
      quarters,
      previousYear: previous.length,
      projected: projected === null ? null : Math.round(projected * 10) / 10,
    },
    limitations: YEAR_LIMITATIONS,
  };
}
