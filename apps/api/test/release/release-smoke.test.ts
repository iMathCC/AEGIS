import { beforeEach, describe, expect, it } from 'vitest';
import { applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { API_CONTENT_SECURITY_POLICY } from '../../src/app';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import staticHeaders from '../../../../apps/web/public/_headers?raw';

/**
 * Smoke test de prontidão: verifica que as Deliveries 12 a 18 funcionam como
 * um único produto sob uma sessão, com dados sintéticos/seed e sem tocar em
 * dados reais. Não substitui os testes de cada módulo — verifica a costura.
 */
const READ_PATHS = [
  '/auth/me',
  '/auth/sessions',
  '/auth/csrf',
  '/studies/dashboard?from=2026-01-01&to=2026-01-31',
  '/studies/courses',
  '/studies/goals?from=2026-01-01&to=2026-01-31',
  '/studies/sessions',
  '/studies/series?from=2026-01-01&to=2026-01-31',
  '/studies/areas',
  '/goals',
  '/goals/dashboard',
  '/goals/areas',
  '/projects',
  '/tasks',
  '/execution/dashboard',
  '/execution/timeline',
  '/intelligence/dashboard',
  '/intelligence/reviews',
  '/intelligence/reviews/saved',
  '/intelligence/timeline',
  '/planning/dashboard',
  '/planning/areas',
  '/planning/goals',
  '/planning/cycles',
  '/planning/vision',
  '/planning/vision/history',
  '/planning/capacity',
  '/planning/capacity/profile',
  '/planning/scenarios',
  '/planning/prioritization',
  '/planning/reviews',
  '/planning/intelligence',
  '/life/dashboard?from=2026-01-01&to=2026-01-31',
  '/life/imports',
  '/life/integration?from=2026-01-01&to=2026-01-31',
  '/intelligence/life-dashboard',
  '/intelligence/cross-domain',
  '/intelligence/catalog',
  '/intelligence/alerts',
  '/intelligence/recommendations',
  '/intelligence/next-actions',
  '/intelligence/performance-review?kind=weekly',
] as const;

const DASHBOARDS = [
  '/studies/dashboard?from=2026-01-01&to=2026-01-31',
  '/goals/dashboard',
  '/execution/dashboard',
  '/intelligence/dashboard',
  '/planning/dashboard',
  '/life/dashboard?from=2026-01-01&to=2026-01-31',
  '/intelligence/life-dashboard',
] as const;

describe('Prontidão de publicação — smoke integrado (Entrega 19)', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('todas as rotas de leitura das Entregas 12 a 18 respondem na mesma sessão', async () => {
    for (const path of READ_PATHS) {
      const response = await client.request(path);
      expect(response.status, path).toBe(200);
      const body = await bodyOf<Record<string, unknown>>(response);
      expect(typeof body, path).toBe('object');
      expect(body, path).not.toBeNull();
      expect(response.headers.get('cache-control'), path).toContain('no-store');
    }
  });

  it('estados vazios são explícitos e não inventam indicadores', async () => {
    for (const path of DASHBOARDS) {
      const response = await client.request(path);
      expect(response.status, path).toBe(200);
      const body = await bodyOf<{ data: Record<string, unknown> }>(response);
      expect(body.data, path).toBeTypeOf('object');
      expect(JSON.stringify(body), path).not.toContain('NaN');
    }

    const alerts = await bodyOf<{ data: unknown[]; meta: { hasMore: boolean } }>(
      await client.request('/intelligence/alerts'),
    );
    expect(alerts.data).toEqual([]);
    expect(alerts.meta.hasMore).toBe(false);

    const actions = await bodyOf<{ data: Array<{ kind: string }> }>(
      await client.request('/intelligence/next-actions'),
    );
    expect(actions.data).toHaveLength(1);
    expect(actions.data[0]?.kind).toBe('data_collection');

    const review = await bodyOf<{ data: { sections: unknown[] } }>(
      await client.request('/intelligence/performance-review?kind=weekly'),
    );
    expect(review.data.sections.length).toBeGreaterThan(0);
  });

  it('mantém as defesas transversais: sessão, CSRF, validação estrita e headers', async () => {
    const anonymous = await newClient();
    const unauthenticated = await anonymous.request('/goals/dashboard');
    expect(unauthenticated.status).toBe(401);

    const noCsrf = await client.request('/goals', {
      method: 'POST',
      skipCsrf: true,
      headers: { 'Idempotency-Key': `release-smoke-${crypto.randomUUID()}` },
      json: { areaKey: 'career', title: 'Teste sem CSRF' },
    });
    expect(noCsrf.status).toBe(403);

    const strict = await client.request('/intelligence/alerts?unexpected=1');
    expect(strict.status).toBe(400);

    const ok = await client.request('/intelligence/catalog');
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toContain('no-store');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(ok.headers.get('strict-transport-security')).toMatch(/max-age/);
    expect(ok.headers.get('x-frame-options')).toBeTruthy();
    expect(ok.headers.get('referrer-policy')).toBe('no-referrer');

    // Assets e JSON têm políticas distintas e complementares: a SPA carrega
    // apenas origem própria; o JSON não carrega nada e nunca é emoldurado.
    expect(staticHeaders).toContain("worker-src 'self'");
    expect(staticHeaders).toContain("manifest-src 'self'");
    expect(staticHeaders).toContain('upgrade-insecure-requests');
    expect(ok.headers.get('content-security-policy')).toBe(API_CONTENT_SECURITY_POLICY);
  });
});
