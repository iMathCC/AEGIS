import {
  capacityQuerySchema,
  createCycleRequestSchema,
  createQuarterlyReviewRequestSchema,
  createScenarioRequestSchema,
  createStrategicAreaRequestSchema,
  createStrategicGoalRequestSchema,
  createVisionRequestSchema,
  cycleListQuerySchema,
  cycleTransitionRequestSchema,
  planningEmptyQuerySchema,
  prioritizationQuerySchema,
  saveCapacityProfileRequestSchema,
  scenarioComparisonDtoSchema,
  scenarioListQuerySchema,
  simulateRequestSchema,
  updateCycleRequestSchema,
  updateQuarterlyReviewRequestSchema,
  updateStrategicAreaRequestSchema,
  updateStrategicGoalRequestSchema,
  updateVisionRequestSchema,
  visionListQuerySchema,
} from '@personal-os/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../../env';
import {
  requestContext,
  mutating,
  parseQuery,
  ifMatchVersion,
  idempotentResponse,
} from '../../lib/route-helpers';
import { authRequired } from '../../middleware/csrf';
import { jsonOk, parseBody as parseBodyRequest } from '../auth/http';
import {
  compare,
  computeCapacity,
  createCycle,
  createScenario,
  createStrategicArea,
  createStrategicGoal,
  createVision,
  getCapacityProfile,
  getCycle,
  getDashboard,
  getIntelligenceIntegration,
  getPrioritization,
  getReview,
  getScenario,
  getVision,
  listCycles,
  listReviews,
  listScenarios,
  listStrategicAreas,
  listStrategicGoals,
  listVisionHistory,
  saveCapacityProfile,
  saveReview,
  simulate,
  transitionCycle,
  updateCycle,
  updateReview,
  updateStrategicArea,
  updateStrategicGoal,
  updateVision,
} from './service';

export const planningRoutes = new Hono<AppEnv>();

planningRoutes.use('*', authRequired);

/* ------------------------------------------------------------------ Painel */

planningRoutes.get('/dashboard', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await getDashboard(requestContext(c)));
});

planningRoutes.get('/intelligence', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await getIntelligenceIntegration(requestContext(c)));
});

/* -------------------------------------------------------------------- Visão */

planningRoutes.get('/vision', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await getVision(requestContext(c)));
});

planningRoutes.get('/vision/history', async (c) => {
  const query = parseQuery(c, visionListQuerySchema);
  return jsonOk(c, await listVisionHistory(requestContext(c), query.limit ?? 50));
});

planningRoutes.post('/vision', async (c) => {
  const input = parseBodyRequest(c, createVisionRequestSchema);
  return idempotentResponse(c, await createVision(requestContext(c), mutating(c), input));
});

planningRoutes.patch('/vision/:id', async (c) => {
  const input = parseBodyRequest(c, updateVisionRequestSchema);
  const result = await updateVision(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

/* ------------------------------------------------------------ Áreas e metas */

planningRoutes.get('/areas', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await listStrategicAreas(requestContext(c)));
});

planningRoutes.post('/areas', async (c) => {
  const input = parseBodyRequest(c, createStrategicAreaRequestSchema);
  return idempotentResponse(c, await createStrategicArea(requestContext(c), mutating(c), input));
});

planningRoutes.patch('/areas/:id', async (c) => {
  const input = parseBodyRequest(c, updateStrategicAreaRequestSchema);
  const result = await updateStrategicArea(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

planningRoutes.get('/goals', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await listStrategicGoals(requestContext(c)));
});

planningRoutes.post('/goals', async (c) => {
  const input = parseBodyRequest(c, createStrategicGoalRequestSchema);
  return idempotentResponse(c, await createStrategicGoal(requestContext(c), mutating(c), input));
});

planningRoutes.patch('/goals/:goalId', async (c) => {
  const input = parseBodyRequest(c, updateStrategicGoalRequestSchema);
  const result = await updateStrategicGoal(
    requestContext(c),
    mutating(c),
    c.req.param('goalId'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

/* -------------------------------------------------------------------- Ciclos */

planningRoutes.get('/cycles', async (c) => {
  const query = parseQuery(c, cycleListQuerySchema);
  return jsonOk(c, await listCycles(requestContext(c), query.status, query.limit));
});

planningRoutes.get('/cycles/:id', async (c) => {
  return jsonOk(c, await getCycle(requestContext(c), c.req.param('id')));
});

planningRoutes.post('/cycles', async (c) => {
  const input = parseBodyRequest(c, createCycleRequestSchema);
  return idempotentResponse(c, await createCycle(requestContext(c), mutating(c), input));
});

planningRoutes.patch('/cycles/:id', async (c) => {
  const input = parseBodyRequest(c, updateCycleRequestSchema);
  const result = await updateCycle(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

planningRoutes.post('/cycles/:id/transition', async (c) => {
  const input = parseBodyRequest(c, cycleTransitionRequestSchema);
  const result = await transitionCycle(
    requestContext(c),
    mutating(c),
    c.req.param('id'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

/* ---------------------------------------------------------------- Capacidade */

planningRoutes.get('/capacity/profile', async (c) => {
  parseQuery(c, planningEmptyQuerySchema);
  return jsonOk(c, await getCapacityProfile(requestContext(c)));
});

planningRoutes.post('/capacity/profile', async (c) => {
  const input = parseBodyRequest(c, saveCapacityProfileRequestSchema);
  const result = await saveCapacityProfile(
    requestContext(c),
    mutating(c),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});

planningRoutes.get('/capacity', async (c) => {
  const query = parseQuery(c, capacityQuerySchema);
  return jsonOk(c, await computeCapacity(requestContext(c), query));
});

planningRoutes.get('/prioritization', async (c) => {
  const query = parseQuery(c, prioritizationQuerySchema);
  return jsonOk(c, await getPrioritization(requestContext(c), query));
});

/* ------------------------------------------------------------------ Cenários */

planningRoutes.post('/scenarios/simulate', async (c) => {
  const input = parseBodyRequest(c, simulateRequestSchema);
  return jsonOk(c, await simulate(requestContext(c), input));
});

planningRoutes.post('/scenarios/compare', async (c) => {
  const input = parseBodyRequest(c, simulateRequestSchema);
  const result = await compare(requestContext(c), input);
  return jsonOk(c, scenarioComparisonDtoSchema.parse(result));
});

planningRoutes.get('/scenarios', async (c) => {
  const query = parseQuery(c, scenarioListQuerySchema);
  return jsonOk(c, await listScenarios(requestContext(c), query.limit ?? 50));
});

planningRoutes.get('/scenarios/:id', async (c) => {
  return jsonOk(c, await getScenario(requestContext(c), c.req.param('id')));
});

planningRoutes.post('/scenarios', async (c) => {
  const input = parseBodyRequest(c, createScenarioRequestSchema);
  return idempotentResponse(c, await createScenario(requestContext(c), mutating(c), input));
});

/* ------------------------------------------------------------------ Revisões */

planningRoutes.get('/reviews', async (c) => {
  return jsonOk(c, await listReviews(requestContext(c)));
});

planningRoutes.get('/reviews/:cycleId', async (c) => {
  return jsonOk(c, await getReview(requestContext(c), c.req.param('cycleId')));
});

planningRoutes.post('/reviews', async (c) => {
  const input = parseBodyRequest(c, createQuarterlyReviewRequestSchema);
  return idempotentResponse(
    c,
    await saveReview(requestContext(c), mutating(c), input.cycleId, input),
  );
});

planningRoutes.patch('/reviews/:cycleId', async (c) => {
  const input = parseBodyRequest(c, updateQuarterlyReviewRequestSchema);
  const result = await updateReview(
    requestContext(c),
    mutating(c),
    c.req.param('cycleId'),
    input,
    ifMatchVersion(c),
  );
  return idempotentResponse(c, result);
});
