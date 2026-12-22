import { sql, type SQL } from 'drizzle-orm';
import { auditStatement, newId, type Database } from '@personal-os/db';
import {
  FINANCE_BUDGET_ALGORITHM,
  budgetProgress,
  conflict,
  effectiveBudgets,
  localDateFor,
  monthElapsedFraction,
  notFound,
  validationError,
} from '@personal-os/domain';
import type { FinanceBudgetsDto, SaveFinanceBudgetRequest } from '@personal-os/shared';
import { envelope, type MutatingRequest } from '../goals/service';
import { executeIdempotent, type IdempotentResult } from '../operations/idempotency';

export type { MutatingRequest };

const MANUAL_SOURCE_ID = 'src_manual';

export interface FinanceBudgetContext {
  db: Database;
  requestId: string;
  subject: string;
  ipHash: string | null;
  now: string;
  timezone: string;
}

interface BudgetRecord {
  categoryId: string;
  effectiveFrom: string;
  limitCents: number;
  version: number;
}

const LIMITATIONS = [
  'O gasto soma apenas despesas ativas lançadas na categoria; transferências e lançamentos arquivados ficam fora.',
  'A projeção é linear (gasto até hoje ÷ fração do mês decorrida) e só aparece após 20% do mês; não considera contas fixas futuras.',
  'Despesas sem categoria não entram em nenhum orçamento.',
];

function todayFor(ctx: FinanceBudgetContext): string {
  const ms = Date.parse(ctx.now);
  if (Number.isNaN(ms)) throw validationError('Instante da requisição inválido.');
  return localDateFor(ms, ctx.timezone);
}

function monthRange(month: string): { from: string; to: string } {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export async function getFinanceBudgets(
  ctx: FinanceBudgetContext,
  month: string,
): Promise<FinanceBudgetsDto> {
  const rows = (await ctx.db.all(sql`
    SELECT b.category_id AS "categoryId", b.effective_from AS "effectiveFrom",
      b.limit_cents AS "limitCents", b.version AS "version"
    FROM finance_budgets b
    INNER JOIN finance_categories c ON c.id = b.category_id AND c.status = 'active'
    WHERE b.effective_from <= ${month} LIMIT 2000
  `)) as BudgetRecord[];
  const effective = effectiveBudgets(rows, month);
  const { from, to } = monthRange(month);
  const spentRows = (await ctx.db.all(sql`
    SELECT category_id AS "categoryId", COALESCE(SUM(amount_cents), 0) AS "spent"
    FROM finance_transactions
    WHERE status = 'active' AND kind = 'expense' AND category_id IS NOT NULL
      AND date >= ${from} AND date <= ${to}
    GROUP BY category_id
  `)) as Array<{ categoryId: string; spent: number }>;
  const spent = new Map(spentRows.map((row) => [row.categoryId, Number(row.spent)]));
  const elapsedFraction = monthElapsedFraction(month, todayFor(ctx));

  return {
    algorithm: FINANCE_BUDGET_ALGORITHM,
    month,
    elapsedFraction,
    budgets: effective.map((row) => {
      const progress = budgetProgress(
        spent.get(row.categoryId) ?? 0,
        row.limitCents,
        elapsedFraction,
      );
      return {
        categoryId: row.categoryId,
        limitCents: row.limitCents,
        effectiveFrom: row.effectiveFrom,
        version: row.version,
        spentCents: progress.spentCents,
        remainingCents: progress.remainingCents,
        ratio: progress.ratio,
        level: progress.level,
        projectedCents: progress.projectedCents,
        atRisk: progress.atRisk,
      };
    }),
    limitations: LIMITATIONS,
  };
}

export async function saveFinanceBudget(
  ctx: FinanceBudgetContext,
  request: MutatingRequest,
  categoryId: string,
  input: SaveFinanceBudgetRequest,
  expectedVersion: number | undefined,
): Promise<IdempotentResult> {
  let existing: BudgetRecord | undefined;

  return executeIdempotent(
    {
      db: ctx.db,
      subject: ctx.subject,
      method: request.method,
      path: request.path,
      query: request.query,
      clientKey: request.clientKey,
      rawBody: request.rawBody,
      now: ctx.now,
      validate: async () => {
        // Mês encerrado é histórico: alterar o planejado retroativamente falsificaria a comparação.
        if (input.month < todayFor(ctx).slice(0, 7)) {
          throw validationError('Mês encerrado não pode ter o orçamento alterado.');
        }
        const category = (await ctx.db.all(sql`
          SELECT kind FROM finance_categories WHERE id = ${categoryId} AND status = 'active' LIMIT 1
        `)) as Array<{ kind: string }>;
        if (category[0] === undefined) throw notFound('Categoria não encontrada.');
        if (category[0].kind !== 'expense') {
          throw validationError('Só categorias de despesa têm orçamento.');
        }
        const found = (await ctx.db.all(sql`
          SELECT category_id AS "categoryId", effective_from AS "effectiveFrom",
            limit_cents AS "limitCents", version AS "version"
          FROM finance_budgets
          WHERE category_id = ${categoryId} AND effective_from = ${input.month} LIMIT 1
        `)) as BudgetRecord[];
        existing = found[0];
        if (existing === undefined) {
          if (expectedVersion !== undefined) throw conflict('Orçamento do mês não existe.');
        } else if (expectedVersion === undefined || expectedVersion !== existing.version) {
          throw conflict('Orçamento foi alterado por outra operação.');
        }
      },
    },
    ({ opId, now }) => {
      const version = (existing?.version ?? 0) + 1;
      const id = newId();
      const statements: SQL[] =
        existing === undefined
          ? [
              sql`INSERT INTO finance_budgets (id, category_id, effective_from, limit_cents, source_id, version, created_operation_id, created_at, updated_at)
                VALUES (${id}, ${categoryId}, ${input.month}, ${input.limitCents}, ${MANUAL_SOURCE_ID}, 1, ${opId}, ${now}, ${now})`,
            ]
          : [
              sql`UPDATE finance_budgets SET limit_cents = ${input.limitCents}, version = ${version},
                updated_operation_id = ${opId}, updated_at = ${now}
                WHERE category_id = ${categoryId} AND effective_from = ${input.month} AND version = ${existing.version}`,
            ];
      statements.push(
        auditStatement(
          {
            entityType: 'finance_budget',
            entityId: existing === undefined ? id : `${categoryId}:${input.month}`,
            action: existing === undefined ? 'create' : 'update',
            actorType: 'user',
            actorId: ctx.subject,
            ...(existing === undefined
              ? {}
              : {
                  beforeJson: JSON.stringify({
                    limitCents: existing.limitCents,
                    version: existing.version,
                  }),
                }),
            afterJson: JSON.stringify({
              categoryId,
              month: input.month,
              limitCents: input.limitCents,
              version,
            }),
            requestId: ctx.requestId,
            ipHash: ctx.ipHash,
          },
          existing !== undefined,
        ),
      );
      return {
        status: existing === undefined ? (201 as const) : (200 as const),
        bodyJson: envelope(ctx.requestId, {
          categoryId,
          month: input.month,
          limitCents: input.limitCents,
          version,
        }),
        statements,
      };
    },
  );
}
