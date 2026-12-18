import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { PwaPromptView } from '@/components/pwa/PwaPromptView';
import { DecisionAlertsView } from '@/features/decision/DecisionAlertsView';
import { EMPTY_ALERT_FILTERS, resolveAlertFocus } from '@/features/decision/format';
import { LifeRecordPanel } from '@/features/life/shared';
import { hasNextCursor, idempotencyKeyFor } from '@/features/life/shared-helpers';
import { alert } from './decision-fixtures';

function renderView(node: ReactNode): string {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe('correções locais de frontend da Entrega 20', () => {
  it('resolve deep link de alerta sem looping e sem cursor opcional', () => {
    expect(resolveAlertFocus(null, [], false, 1)).toBe('none');
    expect(resolveAlertFocus('alert-1', ['alert-2'], false, 1)).toBe('unavailable');
    expect(resolveAlertFocus('alert-1', ['alert-2'], true, 1)).toBe('load-more');
    expect(resolveAlertFocus('alert-1', ['alert-1'], true, 1)).toBe('found');
    expect(resolveAlertFocus('alert-1', ['alert-2'], true, 10)).toBe('unavailable');
    expect(hasNextCursor({ items: [], hasMore: false })).toBe(false);
    expect(hasNextCursor({ items: [], hasMore: true, nextCursor: 'cursor-1' })).toBe(true);
  });

  it('destaca e torna focável o alerta apontado pelo link', () => {
    const html = renderView(
      <DecisionAlertsView
        alerts={[alert]}
        filters={EMPTY_ALERT_FILTERS}
        pendingIds={[]}
        message={null}
        hasMore={false}
        loadingMore={false}
        focusedAlertId={alert.id}
        onFiltersChange={() => {}}
        onAcknowledge={() => {}}
        onDismiss={() => {}}
        onLoadMore={() => {}}
      />,
    );
    expect(html).toContain(`id="decision-alert-${alert.id}"`);
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('tabindex="-1"');
  });

  it('reutiliza a chave da confirmação até o descarte do rascunho', () => {
    let counter = 0;
    const generate = () => `key-${++counter}`;
    expect(idempotencyKeyFor(null, generate)).toBe('key-1');
    expect(idempotencyKeyFor('key-1', generate)).toBe('key-1');
    expect(idempotencyKeyFor(null, generate)).toBe('key-2');
  });

  it('expõe abas e painel com semântica ARIA e alvos de toque de 44 px', () => {
    const html = renderView(
      <LifeRecordPanel
        domain="finance_transactions"
        title="Transações"
        description="Registros reais."
        fields={[{ key: 'amount', label: 'Valor', type: 'number' }]}
        columns={[{ key: 'amount', label: 'Valor' }]}
        period={{ from: '2026-11-01', to: '2026-11-30' }}
      />,
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-controls="life-finance_transactions-panel"');
    expect(html).toContain('id="life-finance_transactions-panel"');
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain('h-11');
  });

  it('mostra avisos explícitos de instalação e atualização da PWA', () => {
    const hidden = renderToStaticMarkup(
      <PwaPromptView
        updateAvailable={false}
        canInstall={false}
        updateDismissed={false}
        installDismissed={false}
        onInstall={() => {}}
        onUpdate={() => {}}
        onDismissUpdate={() => {}}
        onDismissInstall={() => {}}
      />,
    );
    expect(hidden).toBe('');

    const visible = renderToStaticMarkup(
      <PwaPromptView
        updateAvailable
        canInstall
        updateDismissed={false}
        installDismissed={false}
        onInstall={() => {}}
        onUpdate={() => {}}
        onDismissUpdate={() => {}}
        onDismissInstall={() => {}}
      />,
    );
    expect(visible).toContain('Uma nova versão está pronta');
    expect(visible).toContain('Instale o Personal OS');
    expect(visible.match(/Agora não/gu)).toHaveLength(2);
  });
});
