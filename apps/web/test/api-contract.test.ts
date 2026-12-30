import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as client from '@/lib/api';

/**
 * Cada método do cliente contra as rotas que a API registra de verdade. `V` é a versão esperada
 * em `If-Match`; `KEY`, a chave de idempotência. O id tem barra e espaço para exigir codificação.
 */
const ID = 'a/b c';
const E = 'a%2Fb%20c';
const V = 7;
const KEY = 'chave-1';
const B = { campo: 1 };
const P = { from: '2026-01-01', to: '2026-01-31' };
const PQ = 'from=2026-01-01&to=2026-01-31';

type Row = [method: string, args: unknown[], expected: string];

const CONTRACT: Record<string, Row[]> = {
  authApi: [
    ['setupOptions', ['s'], 'POST /auth/setup/options'],
    ['setupVerify', [{ setupToken: 's' }], 'POST /auth/setup/verify'],
    ['loginOptions', [], 'POST /auth/login/options'],
    ['loginVerify', [B], 'POST /auth/login/verify'],
    ['me', [], 'GET /auth/me'],
    ['updateProfile', [B], 'PATCH /auth/profile'],
    ['sessions', [], 'GET /auth/sessions'],
    ['logout', [], 'POST /auth/logout'],
    ['logoutAll', [], 'POST /auth/logout-all'],
    ['revokeSession', [ID], `DELETE /auth/sessions/${E}`],
    ['recoveryVerify', ['c'], 'POST /auth/recovery/verify'],
    ['recoveryRegisterOptions', ['t'], 'POST /auth/recovery/register/options'],
    ['recoveryRegisterVerify', [B], 'POST /auth/recovery/register/verify'],
    ['reauthOptions', [], 'POST /auth/reauth/options'],
    ['reauthVerify', [B], 'POST /auth/reauth/verify'],
    ['passkeys', [], 'GET /auth/passkeys'],
    ['passkeyAddOptions', [], 'POST /auth/passkeys/add/options'],
    ['passkeyAddVerify', [B], 'POST /auth/passkeys/add/verify'],
    ['passkeyRename', [ID, 'n'], `PATCH /auth/passkeys/${E}`],
    ['passkeyRemove', [ID], `DELETE /auth/passkeys/${E}`],
    ['recoveryStatus', [], 'GET /auth/recovery/status'],
    ['recoveryRegeneratePrepare', [], 'POST /auth/recovery/regenerate/prepare'],
    ['recoveryRegenerateConfirm', [B], 'POST /auth/recovery/regenerate/confirm'],
    ['recoveryRegenerateCancel', ['r'], 'POST /auth/recovery/regenerate/cancel'],
  ],
  studiesApi: [
    ['areas', [], 'GET /studies/areas'],
    ['courses', [], 'GET /studies/courses'],
    ['sessions', [], 'GET /studies/sessions'],
    [
      'sessionsPage',
      [{ ...P, courseId: undefined, limit: 50 }],
      `GET /studies/sessions?${PQ}&limit=50`,
    ],
    ['sessionDetail', [ID], `GET /studies/sessions/${E}`],
    ['series', [{ ...P, granularity: 'week' }], `GET /studies/series?${PQ}&granularity=week`],
    ['dashboard', [P.from, P.to, 'c1'], `GET /studies/dashboard?${PQ}&courseId=c1`],
    ['goals', [P.from, P.to], `GET /studies/goals?${PQ}`],
    ['createCourse', [B, KEY], 'POST /studies/courses'],
    ['createGoal', [B, KEY], 'POST /studies/goals'],
    ['createSession', [B, KEY], 'POST /studies/sessions'],
  ],
  exportApi: [
    ['manifest', [], 'GET /export/manifest'],
    ['page', ['tasks', 500], 'GET /export/tables/tasks?after=500&limit=500'],
  ],
  weeklyPlanApi: [
    ['get', [], 'GET /weekly-plan'],
    ['get', ['2026-01-05'], 'GET /weekly-plan?weekStart=2026-01-05'],
    ['save', [B, KEY], 'PUT /weekly-plan'],
    ['save', [B, KEY, V], 'PUT /weekly-plan'],
  ],
  financeBudgetsApi: [
    ['get', ['2026-01'], 'GET /finance-budgets?month=2026-01'],
    ['save', [ID, B, KEY, V], `PUT /finance-budgets/${E}`],
    ['save', [ID, B, KEY], `PUT /finance-budgets/${E}`],
  ],
  personalRecordsApi: [
    ['list', ['goal'], 'GET /personal-records?kind=goal'],
    ['save', ['goal', ID, B, KEY], `PUT /personal-records/goal/${E}`],
    ['save', ['goal', ID, B, KEY, V], `PUT /personal-records/goal/${E}`],
    ['archive', ['goal', ID, KEY, V], `DELETE /personal-records/goal/${E}`],
  ],
  connectorApi: [
    ['status', [], 'GET /connector'],
    ['authorize', [B], 'POST /connector/authorizations'],
    ['revoke', [ID], `DELETE /connector/grants/${E}`],
  ],
  progressApi: [
    ['month', ['2026-01'], 'GET /progress/month?month=2026-01'],
    ['year', ['2026'], 'GET /progress/year?year=2026'],
    ['saveTarget', [B, KEY, V], 'PUT /progress/targets'],
    ['saveTarget', [B, KEY], 'PUT /progress/targets'],
    ['saveReview', ['2026-01', B, KEY, V], 'PUT /progress/reviews/2026-01'],
    ['addEvidence', [B, KEY], 'POST /progress/evidence'],
    ['removeEvidence', [ID, KEY, V], `DELETE /progress/evidence/${E}`],
  ],
  habitsApi: [
    ['today', [], 'GET /habits/today'],
    ['month', ['2026-01'], 'GET /habits?month=2026-01'],
    ['create', [B, KEY], 'POST /habits'],
    ['update', [ID, B, KEY, V], `PATCH /habits/${E}`],
    ['log', [ID, '2026-01-02', B, KEY, V], `PUT /habits/${E}/logs/2026-01-02`],
    ['log', [ID, '2026-01-02', B, KEY], `PUT /habits/${E}/logs/2026-01-02`],
  ],
  observationsApi: [
    ['list', [], 'GET /observations'],
    ['list', [{ ...P, kind: '' }], `GET /observations?${PQ}`],
    ['get', [ID], `GET /observations/${E}`],
    ['summary', [P], `GET /observations/summary?${PQ}`],
    ['create', [B, KEY], 'POST /observations'],
    ['correct', [ID, B, KEY, V], `POST /observations/${E}/correct`],
    ['correct', [ID, B, KEY], `POST /observations/${E}/correct`],
  ],
  goalsApi: [
    ['areas', [], 'GET /goals/areas'],
    ['dashboard', [], 'GET /goals/dashboard'],
    ['dashboard', [undefined, P.from, P.to], `GET /goals/dashboard?${PQ}`],
    ['list', [], 'GET /goals'],
    ['list', [{ q: 'ler mais', area: undefined }], 'GET /goals?q=ler+mais'],
    ['detail', [ID], `GET /goals/${E}`],
    ['create', [B, KEY], 'POST /goals'],
    ['update', [ID, B, KEY, V], `PATCH /goals/${E}`],
    ['complete', [ID, KEY, V], `POST /goals/${E}/complete`],
    ['reopen', [ID, KEY, V], `POST /goals/${E}/reopen`],
    ['archive', [ID, KEY, V], `POST /goals/${E}/archive`],
    ['updateProgress', [ID, 40, KEY, V], `POST /goals/${E}/progress`],
    ['createMilestone', [ID, B, KEY], `POST /goals/${E}/milestones`],
    ['updateMilestone', [ID, 'm1', B, KEY, V], `PATCH /goals/${E}/milestones/m1`],
  ],
  projectsApi: [
    ['list', [{ status: 'active', search: '' }], 'GET /projects?status=active'],
    ['detail', [ID], `GET /projects/${E}`],
    ['create', [B, KEY], 'POST /projects'],
    ['update', [ID, B, KEY, V], `PATCH /projects/${E}`],
    ['remove', [ID, V], `DELETE /projects/${E}`],
    ['setGoals', [ID, ['g1'], V, KEY], `PUT /projects/${E}/goals`],
    ['createMilestone', [ID, { version: V }, KEY], `POST /projects/${E}/milestones`],
    ['updateMilestone', [ID, 'm1', B, KEY, V], `PATCH /projects/${E}/milestones/m1`],
  ],
  tasksApi: [
    ['list', [{ limit: 200 }], 'GET /tasks?limit=200'],
    ['detail', [ID], `GET /tasks/${E}`],
    ['create', [B, KEY], 'POST /tasks'],
    ['update', [ID, B, KEY, V], `PATCH /tasks/${E}`],
    ['complete', [ID, V, KEY], `POST /tasks/${E}/complete`],
    ['setDependencies', [ID, ['t2'], V, KEY], `PUT /tasks/${E}/dependencies`],
    ['remove', [ID, V], `DELETE /tasks/${E}`],
  ],
  executionApi: [
    ['dashboard', [{ date: P.from }], 'GET /execution/dashboard?date=2026-01-01'],
    ['timeline', [P], `GET /execution/timeline?${PQ}`],
  ],
  intelligenceApi: [
    ['dashboard', [{ weeks: 4 }], 'GET /intelligence/dashboard?weeks=4'],
    ['timeline', [{ area: 'goals' }], 'GET /intelligence/timeline?area=goals'],
    ['review', [], 'GET /intelligence/reviews'],
    ['saveReview', [B, KEY], 'POST /intelligence/reviews'],
    ['listSavedReviews', [{ limit: 25 }], 'GET /intelligence/reviews/saved?limit=25'],
    ['getSavedReview', [ID], `GET /intelligence/reviews/saved/${E}`],
    ['updateReview', [ID, B, KEY, V], `PATCH /intelligence/reviews/saved/${E}`],
  ],
  decisionApi: [
    ['lifeDashboard', [P], `GET /intelligence/life-dashboard?${PQ}`],
    ['crossDomain', [P], `GET /intelligence/cross-domain?${PQ}`],
    ['catalog', [], 'GET /intelligence/catalog'],
    ['alerts', [{ limit: 20 }], 'GET /intelligence/alerts?limit=20'],
    ['recommendations', [], 'GET /intelligence/recommendations'],
    ['nextActions', [], 'GET /intelligence/next-actions'],
    ['performanceReview', [{ kind: 'weekly' }], 'GET /intelligence/performance-review?kind=weekly'],
    ['acknowledgeAlert', [ID, { version: V }, KEY], `POST /intelligence/alerts/${E}/acknowledge`],
    ['dismissAlert', [ID, { version: V }, KEY], `POST /intelligence/alerts/${E}/dismiss`],
  ],
  performanceApi: [['dashboard', [], 'GET /intelligence/performance']],
  adaptationApi: [
    ['dashboard', [], 'GET /adaptation/dashboard'],
    ['proposals', [], 'GET /adaptation/proposals'],
    ['scenarios', [], 'GET /adaptation/scenarios'],
    ['history', [{ cursor: 'c2' }], 'GET /adaptation/history?cursor=c2'],
    ['decide', [{ version: V }, KEY], 'POST /adaptation/decisions'],
  ],
  planningApi: [
    ['dashboard', [], 'GET /planning/dashboard'],
    ['intelligence', [], 'GET /planning/intelligence'],
    ['vision', [], 'GET /planning/vision'],
    ['visionHistory', [], 'GET /planning/vision/history?limit=50'],
    ['createVision', [B, KEY], 'POST /planning/vision'],
    ['updateVision', [ID, B, KEY, V], `PATCH /planning/vision/${E}`],
    ['areas', [], 'GET /planning/areas'],
    ['createArea', [B, KEY], 'POST /planning/areas'],
    ['updateArea', [ID, B, KEY, V], `PATCH /planning/areas/${E}`],
    ['strategicGoals', [], 'GET /planning/goals'],
    ['createStrategicGoal', [B, KEY], 'POST /planning/goals'],
    ['updateStrategicGoal', [ID, B, KEY, V], `PATCH /planning/goals/${E}`],
    ['cycles', [], 'GET /planning/cycles'],
    ['cycle', [ID], `GET /planning/cycles/${E}`],
    ['createCycle', [B, KEY], 'POST /planning/cycles'],
    ['updateCycle', [ID, B, KEY, V], `PATCH /planning/cycles/${E}`],
    ['transitionCycle', [ID, B, KEY, V], `POST /planning/cycles/${E}/transition`],
    ['capacityProfile', [], 'GET /planning/capacity/profile'],
    ['saveCapacityProfile', [B, KEY], 'POST /planning/capacity/profile'],
    ['saveCapacityProfile', [B, KEY, V], 'POST /planning/capacity/profile'],
    ['capacity', [P.from], 'GET /planning/capacity?weekStart=2026-01-01'],
    ['prioritization', [], 'GET /planning/prioritization'],
    ['simulate', [B], 'POST /planning/scenarios/simulate'],
    ['compare', [B], 'POST /planning/scenarios/compare'],
    ['scenarios', [], 'GET /planning/scenarios?limit=50'],
    ['scenario', [ID], `GET /planning/scenarios/${E}`],
    ['createScenario', [B, KEY], 'POST /planning/scenarios'],
    ['reviews', [], 'GET /planning/reviews'],
    ['review', [ID], `GET /planning/reviews/${E}`],
    ['saveReview', [B, KEY], 'POST /planning/reviews'],
    ['updateReview', [ID, B, KEY, V], `PATCH /planning/reviews/${E}`],
  ],
  lifeApi: [
    ['dashboard', [P], `GET /life/dashboard?${PQ}`],
    ['integration', [P], `GET /life/integration?${PQ}`],
    ['financeSummary', [P], `GET /life/finance/summary?${PQ}`],
    ['healthSummary', [P], `GET /life/health/summary?${PQ}`],
    ['trainingSummary', [P], `GET /life/training/summary?${PQ}`],
    ['readingSummary', [P], `GET /life/reading/summary?${PQ}`],
    ['timeSummary', [P], `GET /life/time/summary?${PQ}`],
    ...Object.entries({
      finance_accounts: 'finance/accounts',
      finance_categories: 'finance/categories',
      finance_transactions: 'finance/transactions',
      finance_balance_items: 'finance/balance',
      health_metrics: 'health/metrics',
      health_observations: 'health/observations',
      training_sessions: 'training/sessions',
      reading_materials: 'reading/materials',
      reading_sessions: 'reading/sessions',
      reading_notes: 'reading/notes',
      time_entries: 'time/entries',
    }).flatMap(([domain, path]): Row[] => [
      ['list', [domain, P, 'c2'], `GET /life/${path}?${PQ}&cursor=c2`],
      ['history', [domain], `GET /life/${path}/history`],
      ['create', [domain, B, KEY], `POST /life/${path}`],
      ['correct', [domain, ID, B, KEY, V], `PATCH /life/${path}/${E}`],
      ['archive', [domain, ID, KEY, V], `DELETE /life/${path}/${E}`],
    ]),
    ['previewImport', [B], 'POST /life/imports/preview'],
    ['commitImport', [B, KEY], 'POST /life/imports'],
    ['imports', [], 'GET /life/imports?limit=50'],
  ],
};

type Client = Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>>;
const apis = client as unknown as Client;

let serverHas: (method: string, path: string) => boolean;

beforeAll(async () => {
  // Caminho em variável: os tipos do Worker não entram na checagem do frontend.
  const entry = new URL('../../api/src/app.ts', import.meta.url).pathname;
  const { app } = (await import(/* @vite-ignore */ entry)) as {
    app: { routes: { method: string; path: string }[] };
  };
  const routes = app.routes
    .filter((route) => route.method !== 'ALL')
    .map((route) => ({
      method: route.method,
      pattern: new RegExp(`^${route.path.replace(/:[^/]+/g, '[^/]+')}$`),
    }));
  serverHas = (method, path) =>
    routes.some((route) => route.method === method && route.pattern.test(`/api/v1${path}`));
});
afterAll(() => vi.unstubAllGlobals());

it('todo método exportado pelo cliente está no contrato', () => {
  const exported = Object.keys(apis).filter((name) => name.endsWith('Api'));
  expect(Object.keys(CONTRACT).sort()).toEqual(exported.sort());
  for (const name of exported) {
    const covered = new Set(CONTRACT[name]?.map(([method]) => method));
    expect([...covered].sort(), name).toEqual(Object.keys(apis[name] ?? {}).sort());
  }
});

describe.each(Object.entries(CONTRACT))('%s', (name, rows) => {
  it.each(rows)('%s %j → %s', async (method, args, expected) => {
    const seen: { route: string; headers: Record<string, string>; method: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const headers = Object.fromEntries(new Headers(init.headers));
      seen.push({ route: url.replace('/api/v1', ''), headers, method: init.method ?? 'GET' });
      return Response.json({ data: { csrfToken: 't' }, meta: {} });
    });
    await apis[name]?.[method]?.(...args);
    const call = seen.find((item) => item.route !== '/auth/csrf');
    expect(`${call?.method} ${call?.route}`).toBe(expected);
    expect(serverHas(call?.method ?? '', call?.route.split('?')[0] ?? '')).toBe(true);
    const versioned = args.some((arg) => arg === V || (arg as { version?: number })?.version === V);
    expect(call?.headers['if-match']?.replaceAll('"', '')).toBe(versioned ? String(V) : undefined);
    expect(call?.headers['idempotency-key']).toBe(args.includes(KEY) ? KEY : undefined);
  });
});
