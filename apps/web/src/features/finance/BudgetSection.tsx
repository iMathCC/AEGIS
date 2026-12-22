import { useState, type FormEvent } from 'react';
import type { FinanceBudgetDto, FinanceBudgetsDto, FinanceCategoryDto } from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS } from '@/features/planning/fields';
import { failureMessage, formatCents, idempotencyKeyFor } from '@/features/life/shared-helpers';
import { financeBudgetsApi } from '@/lib/api';
import { currentMonth, parseMoneyToCents } from './money';

const LEVEL_TEXT: Record<FinanceBudgetDto['level'], string> = {
  ok: 'Dentro do orçamento',
  warning: 'Atenção: perto do limite',
  over: 'Orçamento estourado',
};

const LEVEL_BAR: Record<FinanceBudgetDto['level'], string> = {
  ok: 'bg-primary',
  warning: 'bg-amber-500',
  over: 'bg-destructive',
};

export function BudgetSection({
  month,
  budgets,
  categories,
  onChanged,
}: {
  readonly month: string;
  readonly budgets: FinanceBudgetsDto;
  readonly categories: readonly FinanceCategoryDto[];
  readonly onChanged: () => void;
}) {
  const names = new Map(categories.map((category) => [category.id, category.name]));
  const withBudget = new Set(budgets.budgets.map((budget) => budget.categoryId));
  const available = categories.filter(
    (category) => category.kind === 'expense' && !withBudget.has(category.id),
  );
  const editable = month >= currentMonth();
  const [adding, setAdding] = useState('');

  return (
    <section className="rounded-xl border border-border bg-card p-5" aria-label="Orçamento do mês">
      <h3 className="font-semibold">Orçamento do mês</h3>
      {budgets.budgets.length === 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          Nenhum orçamento definido. Escolha uma categoria e um limite mensal para acompanhar o
          gasto.
        </p>
      )}
      <ul className="mt-3 space-y-4">
        {budgets.budgets.map((budget) => (
          <BudgetRow
            key={budget.categoryId}
            budget={budget}
            name={names.get(budget.categoryId) ?? 'Categoria'}
            month={month}
            editable={editable}
            onChanged={onChanged}
          />
        ))}
      </ul>
      {editable && available.length > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <label className="text-xs text-muted-foreground">
            Adicionar orçamento
            <select
              className={FIELD_CLASS}
              value={adding}
              onChange={(event) => setAdding(event.target.value)}
            >
              <option value="">Escolha uma categoria</option>
              {available.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          {adding !== '' && (
            <LimitForm
              categoryId={adding}
              month={month}
              label={`Limite mensal de ${names.get(adding) ?? 'categoria'}`}
              onSaved={() => {
                setAdding('');
                onChanged();
              }}
            />
          )}
        </div>
      )}
      {!editable && (
        <p className="mt-3 text-xs text-muted-foreground">
          Mês encerrado: o orçamento fica como histórico e não pode ser alterado.
        </p>
      )}
    </section>
  );
}

function BudgetRow({
  budget,
  name,
  month,
  editable,
  onChanged,
}: {
  readonly budget: FinanceBudgetDto;
  readonly name: string;
  readonly month: string;
  readonly editable: boolean;
  readonly onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const percent = Math.round(budget.ratio * 100);
  return (
    <li>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{name}</span>
        <span className="tabular-nums">
          {formatCents(budget.spentCents)} de {formatCents(budget.limitCents)} · {percent}%
        </span>
      </div>
      <div
        className="mt-1 h-2 rounded bg-muted"
        role="progressbar"
        aria-label={`${name}: ${percent}% do orçamento`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, percent)}
      >
        <div
          className={`h-2 rounded ${LEVEL_BAR[budget.level]}`}
          style={{ width: `${Math.min(100, Math.max(2, percent))}%` }}
        />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {LEVEL_TEXT[budget.level]} ·{' '}
        {budget.remainingCents >= 0
          ? `restam ${formatCents(budget.remainingCents)}`
          : `${formatCents(-budget.remainingCents)} acima do limite`}
        {budget.atRisk && budget.projectedCents !== null
          ? ` · no ritmo atual deve chegar a ${formatCents(budget.projectedCents)}`
          : ''}
      </p>
      {editable &&
        (editing ? (
          <LimitForm
            categoryId={budget.categoryId}
            month={month}
            label={`Novo limite de ${name}`}
            currentVersion={budget.effectiveFrom === month ? budget.version : undefined}
            initial={budget.limitCents}
            onSaved={() => {
              setEditing(false);
              onChanged();
            }}
            onCancel={() => setEditing(false)}
            allowRemove
          />
        ) : (
          <Button
            type="button"
            variant="outline"
            className="mt-2"
            onClick={() => setEditing(true)}
            aria-label={`Alterar limite de ${name}`}
          >
            Alterar limite
          </Button>
        ))}
    </li>
  );
}

function LimitForm({
  categoryId,
  month,
  label,
  currentVersion,
  initial,
  allowRemove = false,
  onSaved,
  onCancel,
}: {
  readonly categoryId: string;
  readonly month: string;
  readonly label: string;
  readonly currentVersion?: number | undefined;
  readonly initial?: number;
  readonly allowRemove?: boolean;
  readonly onSaved: () => void;
  readonly onCancel?: () => void;
}) {
  const [value, setValue] = useState(
    initial === undefined ? '' : (initial / 100).toFixed(2).replace('.', ','),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);

  async function save(limitCents: number, event?: FormEvent) {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    const idempotencyKey = idempotencyKeyFor(key);
    setKey(idempotencyKey);
    try {
      await financeBudgetsApi.save(
        categoryId,
        { month, limitCents },
        idempotencyKey,
        currentVersion,
      );
      onSaved();
    } catch (cause) {
      setError(failureMessage(cause));
      setKey(null);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    const cents = parseMoneyToCents(value);
    if (cents === null || cents <= 0) {
      event.preventDefault();
      setError('Informe um limite válido, como 800,00.');
      return;
    }
    void save(cents, event);
  }

  return (
    <form
      onSubmit={submit}
      className="mt-2 flex flex-wrap items-end gap-2"
      aria-label={`Definir orçamento: ${label}`}
    >
      <label className="text-xs text-muted-foreground">
        {label} (R$)
        <input
          className={FIELD_CLASS}
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setKey(null);
          }}
        />
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? 'Salvando…' : 'Salvar limite'}
      </Button>
      {allowRemove && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void save(0)}>
          Remover orçamento
        </Button>
      )}
      {onCancel !== undefined && (
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancelar
        </Button>
      )}
      {error !== null && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
