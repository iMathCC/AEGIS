import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv } from './env';
import { bodyLimit } from './middleware/body-limit';
import { noStore } from './middleware/cache';
import { apiContext } from './middleware/context';
import { adaptationRoutes } from './modules/adaptation/routes';
import { decisionRoutes } from './modules/decision/routes';
import { observationsRoutes } from './modules/observations/routes';
import { originAndCsrf } from './middleware/csrf';
import { connectorManagementRoutes } from './modules/connector/management';
import { connectorContext, connectorRoutes, wellKnownRoutes } from './modules/connector/routes';
import { errorHandler } from './middleware/error';
import { hsts, HSTS_VALUE } from './middleware/hsts';
import { requestLogging } from './middleware/observability';
import { rateLimitForRequest } from './middleware/rate-limit';
import { requestId } from './middleware/request-id';
import { authRoutes } from './modules/auth/routes';
import { exportRoutes } from './modules/export/routes';
import { executionRoutes } from './modules/execution/routes';
import { goalsRoutes } from './modules/goals/routes';
import { habitRoutes } from './modules/habits/routes';
import { healthRoutes } from './modules/health/routes';
import { intelligenceRoutes } from './modules/intelligence/routes';
import { lifeRoutes } from './modules/life/routes';
import { planningRoutes } from './modules/planning/routes';
import { progressRoutes } from './modules/progress/routes';
import { projectsRoutes } from './modules/projects/routes';
import { studiesRoutes } from './modules/studies/routes';
import { financeBudgetRoutes } from './modules/finance-budgets/routes';
import { personalRecordRoutes } from './modules/personal-records/routes';
import { weeklyPlanRoutes } from './modules/weekly-plan/routes';
import { tasksRoutes } from './modules/tasks/routes';

/** Respostas da API são só JSON: nada nelas pode carregar recurso nem ser emoldurado. */
const apiHeaders = secureHeaders({
  strictTransportSecurity: HSTS_VALUE,
  contentSecurityPolicy: {
    defaultSrc: ["'none'"],
    baseUri: ["'none'"],
    formAction: ["'none'"],
    frameAncestors: ["'none'"],
    objectSrc: ["'none'"],
  },
});

function createApp() {
  const app = new Hono<AppEnv>();

  app.onError(errorHandler);
  app.use('*', hsts);

  // Conector do Claude: fora de /api/v1, sem cookie nem CSRF; só o token do conector vale.
  for (const path of ['/api/connector/*', '/.well-known/*'] as const) {
    app.use(path, requestId);
    app.use(path, requestLogging);
    app.use(path, noStore);
    app.use(path, apiHeaders);
    app.use(path, connectorContext);
    app.use(path, bodyLimit);
  }
  app.route('/api/connector', connectorRoutes);
  app.route('/.well-known', wellKnownRoutes);

  app.use('/api/v1/*', requestId);
  app.use('/api/v1/*', requestLogging);
  app.use('/api/v1/*', noStore);
  app.use('/api/v1/*', apiHeaders);
  app.use('/api/v1/*', apiContext);
  app.use('/api/v1/*', bodyLimit);
  app.use('/api/v1/*', originAndCsrf);
  app.use('/api/v1/*', rateLimitForRequest());

  app.route('/api/v1', healthRoutes);
  app.route('/api/v1/auth', authRoutes);
  app.route('/api/v1/studies', studiesRoutes);
  app.route('/api/v1/goals', goalsRoutes);
  app.route('/api/v1/projects', projectsRoutes);
  app.route('/api/v1/tasks', tasksRoutes);
  app.route('/api/v1/execution', executionRoutes);
  app.route('/api/v1/intelligence', intelligenceRoutes);
  app.route('/api/v1/intelligence', decisionRoutes);
  app.route('/api/v1/adaptation', adaptationRoutes);
  app.route('/api/v1/planning', planningRoutes);
  app.route('/api/v1/life', lifeRoutes);
  app.route('/api/v1/observations', observationsRoutes);
  app.route('/api/v1/export', exportRoutes);
  app.route('/api/v1/weekly-plan', weeklyPlanRoutes);
  app.route('/api/v1/finance-budgets', financeBudgetRoutes);
  app.route('/api/v1/personal-records', personalRecordRoutes);
  app.route('/api/v1/habits', habitRoutes);
  app.route('/api/v1/progress', progressRoutes);
  app.route('/api/v1/connector', connectorManagementRoutes);

  app.notFound((c) => {
    return c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'Recurso não encontrado.',
          requestId: c.get('requestId') ?? 'unknown',
        },
      },
      404,
    );
  });

  return app;
}

export const app = createApp();
