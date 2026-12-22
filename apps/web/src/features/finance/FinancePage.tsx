import { useState, type FormEvent } from 'react';
import type {
  FinanceAccountDto,
  FinanceCategoryDto,
  FinanceTransactionDto,
} from '@personal-os/shared';
import { EmptyState, ErrorPanel, LoadingPanel } from '@/components/states';
import { Button } from '@/components/ui/button';
import { FIELD_CLASS } from '@/features/planning/fields';
import { FinanceAdvanced } from '@/features/life/FinancePage';
import { PageHeader } from '@/features/life/shared';
import {
  failureMessage,
  formatCents,
  idempotencyKeyFor,
  useLifeResource,
} from '@/features/life/shared-helpers';
import { lifeApi, type LifePeriod } from '@/lib/api';
import {
  DEFAULT_CATEGORIES,
  accountBalances,
  currentMonth,
  expenseBreakdown,
  localDateString,
  monthLabel,
  monthRange,
  parseMoneyToCents,
  savingsRate,
  shiftMonth,
} from './money';

const MAX_PAGES = 20;

async function loadAll<
  D extends 'finance_accounts' | 'finance_categories' | 'finance_transactions',
>(domain: D, period: LifePeriod, signal: AbortSignal) {
  const items = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await lifeApi.list(domain, period, cursor, signal);
    items.push(...result.items);
    if (result.nextCursor === undefined) break;
    cursor = result.nextCursor;
  }
  return items;
}

/** Contas e categorias não dependem do mês; usa uma janela ampla para listá-las. */
const ALL_TIME: LifePeriod = { from: '1970-01-01', to: '2999-12-31' };

export function FinancePage() {
  const [view, setView] = useState<'month' | 'advanced'>('month');
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Áreas da vida · finanças"
        title="Finanças"
        description="Registre em segundos, veja para onde o dinheiro vai e acompanhe o mês. Tudo manual e privado: nenhum acesso bancário."
      />
      <div className="flex gap-2" role="group" aria-label="Modo de visualização">
        <Button
          type="button"
          variant={view === 'month' ? 'default' : 'outline'}
          onClick={() => setView('month')}
        >
          Mês
        </Button>
        <Button
          type="button"
          variant={view === 'advanced' ? 'default' : 'outline'}
          onClick={() => setView('advanced')}
        >
          Dados avançados
        </Button>
      </div>
      {view === 'month' ? <MonthView /> : <FinanceAdvanced />}
    </div>
  );
}

function MonthView() {
  const [month, setMonth] = useState(() => currentMonth());
  const period = monthRange(month);
  const previous = monthRange(shiftMonth(month, -1));

  const base = useLifeResource(async (signal) => {
    const [accounts, categories] = await Promise.all([
      loadAll('finance_accounts', ALL_TIME, signal),
      loadAll('finance_categories', ALL_TIME, signal),
    ]);
    return { accounts, categories };
  }, []);
  const data = useLifeResource(
    async (signal) => {
      const [summary, before, transactions, allTx] = await Promise.all([
        lifeApi.financeSummary(period, signal),
        lifeApi.financeSummary(previous, signal),
        loadAll('finance_transactions', period, signal),
        loadAll('finance_transactions', ALL_TIME, signal),
      ]);
      return { summary, before, transactions, allTx };
    },
    [month],
  );

  // Dados de outro mês (durante a troca) não podem aparecer sob o rótulo do mês novo.
  const fresh = data.data !== null && data.data.summary.from === period.from;

  const refresh = () => {
    base.reload();
    data.reload();
  };

  // Só bloqueia a tela na primeira carga: em recargas mantém o formulário montado
  // (senão a confirmação do lançamento some e o rascunho é perdido).
  if (base.data === null && base.status === 'loading')
    return <LoadingPanel label="Carregando contas e categorias…" />;
  if (base.data === null)
    return (
      <ErrorPanel
        title="Não foi possível carregar as finanças"
        message={base.error ?? 'Tente novamente.'}
        onRetry={base.reload}
      />
    );
  const { accounts, categories } = base.data;
  if (accounts.length === 0)
    return <Onboarding onDone={refresh} hasCategories={categories.length > 0} />;

  return (
    <div className="space-y-6">
      <QuickEntry accounts={accounts} categories={categories} onSaved={data.reload} />
      <div className="flex items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={() => setMonth(shiftMonth(month, -1))}>
          ← Anterior
        </Button>
        <h2 className="text-lg font-semibold capitalize">{monthLabel(month)}</h2>
        <Button
          type="button"
          variant="outline"
          disabled={month >= currentMonth()}
          onClick={() => setMonth(shiftMonth(month, 1))}
        >
          Próximo →
        </Button>
      </div>
      {!fresh && data.status === 'loading' && <LoadingPanel label="Carregando o mês…" />}
      {!fresh && data.status === 'error' && (
        <ErrorPanel
          title="Não foi possível carregar o mês"
          message={data.error ?? 'Tente novamente.'}
          onRetry={data.reload}
        />
      )}
      {fresh && data.data !== null && (
        <MonthBody
          accounts={accounts}
          categories={categories}
          summary={data.data.summary}
          before={data.data.before}
          transactions={data.data.transactions}
          allTransactions={data.data.allTx}
        />
      )}
    </div>
  );
}

function MonthBody({
  accounts,
  categories,
  summary,
  before,
  transactions,
  allTransactions,
}: {
  readonly accounts: readonly FinanceAccountDto[];
  readonly categories: readonly FinanceCategoryDto[];
  readonly summary: Awaited<ReturnType<typeof lifeApi.financeSummary>>;
  readonly before: Awaited<ReturnType<typeof lifeApi.financeSummary>>;
  readonly transactions: readonly FinanceTransactionDto[];
  readonly allTransactions: readonly FinanceTransactionDto[];
}) {
  const rate = savingsRate(summary.incomeCents, summary.expenseCents);
  const breakdown = expenseBreakdown(summary, categories);
  const balances = accountBalances(accounts, allTransactions);
  const categoryName = new Map(categories.map((category) => [category.id, category.name]));
  const accountName = new Map(accounts.map((account) => [account.id, account.name]));
  const delta = summary.expenseCents - before.expenseCents;
  const recent = [...transactions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);

  return (
    <div className="space-y-6">
      <section aria-label="Resumo do mês" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Receitas" value={formatCents(summary.incomeCents)} />
        <Card label="Despesas" value={formatCents(summary.expenseCents)} />
        <Card
          label="Resultado"
          value={formatCents(summary.netCents)}
          hint={
            rate === null
              ? 'Sem receita no mês'
              : `Você guardou ${Math.round(rate * 100)}% da receita`
          }
        />
        <Card
          label="Despesas vs. mês anterior"
          value={before.expenseCents === 0 ? '—' : `${delta > 0 ? '+' : ''}${formatCents(delta)}`}
          hint={
            before.expenseCents === 0
              ? 'Sem dados do mês anterior'
              : `Mês anterior: ${formatCents(before.expenseCents)}`
          }
        />
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="font-semibold">Para onde foi o dinheiro</h3>
        {breakdown.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhuma despesa registrada no mês.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {breakdown.map((row) => (
              <li key={row.categoryId ?? 'none'}>
                <div className="flex justify-between text-sm">
                  <span>{row.name}</span>
                  <span className="tabular-nums">
                    {formatCents(row.amountCents)} · {Math.round(row.share * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-2 rounded bg-muted" aria-hidden="true">
                  <div
                    className="h-2 rounded bg-primary"
                    style={{ width: `${Math.max(2, Math.round(row.share * 100))}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="font-semibold">Saldo por conta (estimado)</h3>
        <ul className="mt-3 divide-y divide-border">
          {balances.map((balance) => (
            <li key={balance.accountId} className="flex justify-between py-2 text-sm">
              <span>{balance.name}</span>
              <span className="tabular-nums">{formatCents(balance.balanceCents)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Saldo inicial + receitas − despesas lançadas.
          {balances.some((balance) => balance.transfersIgnored > 0)
            ? ' Transferências não alteram este valor, então ele pode divergir do saldo real.'
            : ''}
        </p>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <h3 className="font-semibold">Lançamentos do mês</h3>
        {recent.length === 0 ? (
          <EmptyState title="Nada lançado neste mês" description="Use o lançamento rápido acima." />
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {recent.map((tx) => (
              <li key={tx.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <p className="truncate">{tx.description}</p>
                  <p className="text-xs text-muted-foreground">
                    {tx.date.split('-').reverse().join('/')} ·{' '}
                    {tx.categoryId === null
                      ? tx.kind === 'transfer'
                        ? 'Transferência'
                        : 'Sem categoria'
                      : (categoryName.get(tx.categoryId) ?? 'Categoria removida')}{' '}
                    · {accountName.get(tx.accountId) ?? 'Conta'}
                  </p>
                </div>
                <span
                  className={`tabular-nums ${tx.kind === 'income' ? 'text-primary' : ''}`}
                  aria-label={`${tx.kind === 'income' ? 'Receita' : tx.kind === 'expense' ? 'Despesa' : 'Transferência'} de ${formatCents(tx.amountCents)}`}
                >
                  {tx.kind === 'income' ? '+' : tx.kind === 'expense' ? '−' : ''}
                  {formatCents(tx.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Para corrigir ou ver o histórico de um lançamento, use “Dados avançados”.
        </p>
      </section>
    </div>
  );
}

function Card({
  label,
  value,
  hint,
}: {
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
      {hint !== undefined && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function QuickEntry({
  accounts,
  categories,
  onSaved,
}: {
  readonly accounts: readonly FinanceAccountDto[];
  readonly categories: readonly FinanceCategoryDto[];
  readonly onSaved: () => void;
}) {
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? '');
  const [date, setDate] = useState(() => localDateString(new Date()));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [key, setKey] = useState<string | null>(null);

  const options = categories.filter((category) => category.kind === kind);
  const cents = parseMoneyToCents(amount);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (cents === null || cents <= 0) {
      setMessage({ ok: false, text: 'Informe um valor válido, como 25,90.' });
      return;
    }
    if (description.trim() === '') {
      setMessage({ ok: false, text: 'Descreva o lançamento.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    const idempotencyKey = idempotencyKeyFor(key);
    setKey(idempotencyKey);
    try {
      await lifeApi.create(
        'finance_transactions',
        {
          accountId,
          kind,
          amountCents: cents,
          date,
          description: description.trim(),
          categoryId: categoryId === '' ? null : categoryId,
        },
        idempotencyKey,
      );
      setKey(null);
      setAmount('');
      setDescription('');
      setMessage({ ok: true, text: `${kind === 'expense' ? 'Despesa' : 'Receita'} registrada.` });
      onSaved();
    } catch (cause) {
      setMessage({ ok: false, text: failureMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Lançamento rápido"
      className="space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex gap-2" role="group" aria-label="Tipo de lançamento">
        {(
          [
            ['expense', 'Despesa'],
            ['income', 'Receita'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            type="button"
            variant={kind === value ? 'default' : 'outline'}
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setCategoryId('');
              setKey(null);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-muted-foreground">
          Valor (R$)
          <input
            className={FIELD_CLASS}
            inputMode="decimal"
            autoComplete="off"
            placeholder="25,90"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setKey(null);
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground sm:col-span-1 lg:col-span-3">
          Descrição
          <input
            className={FIELD_CLASS}
            maxLength={300}
            placeholder={kind === 'expense' ? 'Almoço, mercado, ônibus…' : 'Salário, freela…'}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
              setKey(null);
            }}
          />
        </label>
        <label className="text-xs text-muted-foreground">
          Categoria
          <select
            className={FIELD_CLASS}
            value={categoryId}
            onChange={(event) => {
              setCategoryId(event.target.value);
              setKey(null);
            }}
          >
            <option value="">Sem categoria</option>
            {options.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Conta
          <select
            className={FIELD_CLASS}
            value={accountId}
            onChange={(event) => {
              setAccountId(event.target.value);
              setKey(null);
            }}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">
          Data
          <input
            type="date"
            className={FIELD_CLASS}
            value={date}
            max={localDateString(new Date())}
            onChange={(event) => {
              setDate(event.target.value);
              setKey(null);
            }}
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Salvando…' : 'Registrar'}
          </Button>
        </div>
      </div>
      <p
        role="status"
        className={`text-sm ${message?.ok === false ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {message?.text ?? ''}
      </p>
    </form>
  );
}

function Onboarding({
  onDone,
  hasCategories,
}: {
  readonly onDone: () => void;
  readonly hasCategories: boolean;
}) {
  const [name, setName] = useState('Conta principal');
  const [balance, setBalance] = useState('0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(event: FormEvent) {
    event.preventDefault();
    const cents = parseMoneyToCents(balance);
    if (cents === null) {
      setError('Informe o saldo atual, como 1.250,00 (use 0 se não souber).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await lifeApi.create(
        'finance_accounts',
        {
          name: name.trim(),
          type: 'checking',
          initialBalanceCents: cents,
          includeInPatrimony: true,
        },
        crypto.randomUUID(),
      );
      if (!hasCategories) {
        for (const category of DEFAULT_CATEGORIES) {
          await lifeApi.create(
            'finance_categories',
            { name: category.name, kind: category.kind, externalId: `default:${category.slug}` },
            crypto.randomUUID(),
          );
        }
      }
      onDone();
    } catch (cause) {
      setError(failureMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void start(event)}
      aria-label="Configurar finanças"
      className="max-w-lg space-y-4 rounded-xl border border-border bg-card p-5"
    >
      <h2 className="text-lg font-semibold">Vamos começar</h2>
      <p className="text-sm text-muted-foreground">
        Crie sua primeira conta e informe o saldo de hoje. Também preparo categorias comuns
        (Moradia, Mercado, Transporte, Salário…), que você pode editar depois.
      </p>
      <label className="block text-xs text-muted-foreground">
        Nome da conta
        <input
          className={FIELD_CLASS}
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="block text-xs text-muted-foreground">
        Saldo atual (R$)
        <input
          className={FIELD_CLASS}
          inputMode="decimal"
          value={balance}
          onChange={(event) => setBalance(event.target.value)}
        />
      </label>
      {error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy || name.trim() === ''}>
        {busy ? 'Criando…' : 'Começar'}
      </Button>
    </form>
  );
}
