import { useState, type FormEvent } from 'react';
import type { FinanceCategoryDto, FinanceTransactionDto } from '@personal-os/shared';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS } from '@/features/planning/fields';
import { failureMessage, formatCents, idempotencyKeyFor } from '@/features/life/shared-helpers';
import { lifeApi } from '@/lib/api';
import { parseMoneyToCents } from './money';

const KIND_LABEL = { income: 'Receita', expense: 'Despesa', transfer: 'Transferência' } as const;

export function TransactionRow({
  tx,
  categories,
  categoryLabel,
  accountLabel,
  onChanged,
}: {
  readonly tx: FinanceTransactionDto;
  readonly categories: readonly FinanceCategoryDto[];
  readonly categoryLabel: string;
  readonly accountLabel: string;
  readonly onChanged: () => void;
}) {
  const [mode, setMode] = useState<'view' | 'edit' | 'confirm-delete'>('view');
  const [amount, setAmount] = useState((tx.amountCents / 100).toFixed(2).replace('.', ','));
  const [description, setDescription] = useState(tx.description);
  const [categoryId, setCategoryId] = useState(tx.categoryId ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);

  const options = categories.filter(
    (category) => tx.kind !== 'transfer' && category.kind === tx.kind,
  );

  async function run(action: (idempotencyKey: string) => Promise<unknown>) {
    setBusy(true);
    setError(null);
    const idempotencyKey = idempotencyKeyFor(key);
    setKey(idempotencyKey);
    try {
      await action(idempotencyKey);
      setKey(null);
      setMode('view');
      onChanged();
    } catch (cause) {
      setError(failureMessage(cause));
      setKey(null);
    } finally {
      setBusy(false);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents <= 0) {
      setError('Informe um valor válido, como 25,90.');
      return;
    }
    if (description.trim() === '') {
      setError('Descreva o lançamento.');
      return;
    }
    void run((idempotencyKey) =>
      lifeApi.correct(
        'finance_transactions',
        tx.id,
        {
          amountCents: cents,
          description: description.trim(),
          categoryId: categoryId === '' ? null : categoryId,
        },
        idempotencyKey,
        tx.version,
      ),
    );
  }

  if (mode === 'edit') {
    return (
      <li className="py-3">
        <form onSubmit={save} aria-label={`Corrigir ${tx.description}`} className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs text-muted-foreground">
              Valor (R$)
              <input
                className={FIELD_CLASS}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </label>
            <label className="text-xs text-muted-foreground sm:col-span-2">
              Descrição
              <input
                className={FIELD_CLASS}
                maxLength={300}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {tx.kind !== 'transfer' && (
              <label className="text-xs text-muted-foreground sm:col-span-3">
                Categoria
                <select
                  className={FIELD_CLASS}
                  value={categoryId}
                  onChange={(event) => setCategoryId(event.target.value)}
                >
                  <option value="">Sem categoria</option>
                  {options.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar correção'}
            </Button>
            <Button type="button" variant="outline" onClick={() => setMode('view')}>
              Cancelar
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            A versão anterior fica guardada no histórico.
          </p>
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </form>
      </li>
    );
  }

  return (
    <li className="py-2 text-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate">{tx.description}</p>
          <p className="text-xs text-muted-foreground">
            {tx.date.split('-').reverse().join('/')} · {categoryLabel} · {accountLabel}
          </p>
        </div>
        <span
          className={`tabular-nums ${tx.kind === 'income' ? 'text-primary' : ''}`}
          aria-label={`${KIND_LABEL[tx.kind]} de ${formatCents(tx.amountCents)}`}
        >
          {tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : ''}
          {formatCents(tx.amountCents)}
        </span>
      </div>
      {mode === 'confirm-delete' ? (
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          role="alertdialog"
          aria-label="Confirmar exclusão"
        >
          <span className="text-xs">
            Excluir este lançamento? Ele sai dos totais, mas fica no histórico.
          </span>
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              void run((idempotencyKey) =>
                lifeApi.archive('finance_transactions', tx.id, idempotencyKey, tx.version),
              )
            }
          >
            {busy ? 'Excluindo…' : 'Confirmar exclusão'}
          </Button>
          <Button type="button" variant="outline" onClick={() => setMode('view')}>
            Manter
          </Button>
        </div>
      ) : (
        <div className="mt-1 flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setMode('edit')}
            aria-label={`Corrigir ${tx.description}`}
          >
            Corrigir
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setMode('confirm-delete')}
            aria-label={`Excluir ${tx.description}`}
          >
            Excluir
          </Button>
        </div>
      )}
      {error !== null && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  );
}
