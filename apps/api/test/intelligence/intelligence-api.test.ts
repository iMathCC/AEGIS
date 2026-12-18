import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { beforeEach, describe, expect, it } from 'vitest';
import { bodyOf, newClient, performSetup, type Client } from '../auth/helpers';
import { all, applyIntelligenceSchema, executeSql, resetDatabase, run } from '../db/helpers';

interface Envelope<T> {
  data: T;
  meta: { requestId: string; nextCursor?: string; hasMore?: boolean };
}

interface DashboardDto {
  date: string;
  timezone: string;
  generatedAt: string;
  window: { from: string; to: string };
  metrics: Array<Record<string, unknown>>;
  series: Array<{ id: string; points: Array<{ date: string; value: number | null }> }>;
  trends: Array<Record<string, unknown>>;
  consistency: Array<Record<string, unknown>>;
  alerts: Array<Record<string, unknown>>;
  recommendations: Array<Record<string, unknown>>;
  projections: Array<Record<string, unknown>>;
  coverage: { sources: Array<Record<string, unknown>>; unconnectedAreas: string[] };
  currentState: Record<string, number>;
  sourcesWithData: string[];
  truncated: boolean;
  algorithms: Record<string, string>;
}

interface TimelineEventDto {
  id: string;
  kind: string;
  area: string;
  occurredAt: string;
  entityId: string;
  title: string;
  detail: string | null;
  status: string | null;
  href: string | null;
}

interface SnapshotDto {
  schemaVersion: number;
  weekStart: string;
  weekEnd: string;
  generatedAt: string;
  periods: Record<string, { from: string; to: string }>;
  sections: {
    happened: Array<{ code: string; label: string }>;
    advanced: Array<{ code: string; label: string }>;
    behind: Array<{ code: string; label: string }>;
    attention: Array<{ code: string; label: string }>;
    next: Array<{ code: string; label: string }>;
  };
  limitations: string[];
}

interface ReviewDto {
  id: string;
  version: number;
  weekStart: string;
  weekEnd: string;
  timezone: string;
  status: string;
  snapshot: SnapshotDto;
  reflections: Record<string, string | null>;
  createdAt: string;
  updatedAt: string;
}

interface ComputedReviewDto {
  status: string;
  weekStart: string;
  weekEnd: string;
  timezone: string;
  snapshot: SnapshotDto;
  saved: ReviewDto | null;
}

const TIMEZONE = 'America/Sao_Paulo';

function localDate(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

function shift(date: string, days: number): string {
  const instant = new Date(`${date}T00:00:00.000Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

function weekStart(date: string): string {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return shift(date, -(day === 0 ? 6 : day - 1));
}

describe('API de Inteligência e Revisão da Entrega 15', () => {
  let client: Client;
  const today = localDate(new Date());
  const currentWeek = weekStart(today);

  beforeEach(async () => {
    await resetDatabase();
    await applyIntelligenceSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  });

  async function studySession(offsetDays: number, minutes: number): Promise<void> {
    const date = shift(today, offsetDays);
    await run(
      `INSERT INTO study_sessions
        (id, topic, started_at, local_date, timezone, duration_minutes, source_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'src_manual', ?, ?)`,
      `00000000-0000-4000-8000-${String(Math.abs(offsetDays)).padStart(12, '0')}`,
      `Estudo ${date}`,
      `${date}T12:00:00.000Z`,
      date,
      TIMEZONE,
      minutes,
      new Date().toISOString(),
      new Date().toISOString(),
    );
  }

  async function getDashboard(query = ''): Promise<DashboardDto> {
    const response = await client.request(`/intelligence/dashboard${query}`);
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<DashboardDto>>(response)).data;
  }

  async function getComputed(target = currentWeek): Promise<ComputedReviewDto> {
    const response = await client.request(
      `/intelligence/reviews?weekStart=${encodeURIComponent(target)}`,
    );
    expect(response.status).toBe(200);
    return (await bodyOf<Envelope<ComputedReviewDto>>(response)).data;
  }

  it('exige sessão e valida todos os parâmetros de entrada', async () => {
    const anonymous = await newClient();
    expect((await anonymous.request('/intelligence/dashboard')).status).toBe(401);
    expect((await anonymous.request('/intelligence/timeline')).status).toBe(401);
    expect((await anonymous.request('/intelligence/reviews')).status).toBe(401);
    expect((await anonymous.request('/intelligence/reviews/saved')).status).toBe(401);

    expect((await client.request('/intelligence/dashboard?weeks=1')).status).toBe(400);
    expect((await client.request('/intelligence/dashboard?weeks=9')).status).toBe(400);
    expect((await client.request('/intelligence/dashboard?extra=1')).status).toBe(400);
    expect((await client.request('/intelligence/timeline?limit=201')).status).toBe(400);
    expect((await client.request('/intelligence/timeline?area=finance')).status).toBe(400);
    expect((await client.request('/intelligence/timeline?cursor=invalido')).status).toBe(400);
    expect(
      (await client.request('/intelligence/timeline?from=2026-11-23&to=2026-11-22')).status,
    ).toBe(400);
    expect((await client.request('/intelligence/reviews?weekStart=2026-02-30')).status).toBe(400);
    expect((await client.request('/intelligence/reviews/saved?limit=201')).status).toBe(400);
    expect((await client.request('/intelligence/reviews/saved?cursor=nao-e-uma-data')).status).toBe(
      400,
    );
  });

  it('publica métricas, séries, tendências, cobertura e alertas de registros reais', async () => {
    await studySession(-21, 60);
    await studySession(-14, 90);
    await studySession(-7, 120);
    await studySession(0, 150);

    const dashboard = await getDashboard('?weeks=4');
    expect(dashboard).toMatchObject({
      date: today,
      timezone: TIMEZONE,
      // A janela é móvel: `weeks=4` significa 28 dias terminando hoje, não semanas calendário.
      window: { from: shift(today, -27), to: today },
      currentState: { studyMinutes: 150, studySessions: 1 },
      sourcesWithData: expect.arrayContaining(['study_sessions']),
      truncated: false,
    });
    expect(Object.keys(dashboard).sort()).toEqual([
      'alerts',
      'algorithms',
      'consistency',
      'coverage',
      'currentState',
      'date',
      'generatedAt',
      'metrics',
      'projections',
      'recommendations',
      'series',
      'sourcesWithData',
      'timezone',
      'trends',
      'truncated',
      'window',
    ]);
    const studySeries = dashboard.series.find((item) => item.id === 'study_minutes');
    // A janela é de 28 dias móveis; o número de semanas calendário muda com o dia da semana.
    const firstWeek = weekStart(shift(today, -27));
    const expectedWeeks =
      Math.round((Date.parse(weekStart(today)) - Date.parse(firstWeek)) / (7 * 86_400_000)) + 1;
    expect(studySeries?.points).toHaveLength(expectedWeeks);
    expect(studySeries?.points.filter((point) => point.value === null)).toHaveLength(
      expectedWeeks - 4,
    );
    expect(
      studySeries?.points
        .map((point) => point.value)
        .filter((value): value is number => value !== null),
    ).toEqual([60, 90, 120, 150]);
    const studyTrend = dashboard.trends.find((item) => item.id === 'study_minutes');
    expect(studyTrend).toMatchObject({ status: 'ok', direction: 'up', observedPoints: 4 });
    expect(dashboard.coverage.unconnectedAreas).toEqual(
      expect.arrayContaining(['finance', 'health', 'training', 'reading']),
    );
    expect(Object.keys(dashboard.metrics[0] ?? {}).sort()).toEqual([
      'algorithmVersion',
      'area',
      'confidence',
      'coverage',
      'id',
      'kind',
      'name',
      'period',
      'referenceDate',
      'source',
      'unit',
      'value',
    ]);
  });

  it('marca projeções insuficientes sem inventar números', async () => {
    await studySession(-7, 60);
    await studySession(0, 90);
    const dashboard = await getDashboard('?weeks=4');
    expect(dashboard.projections.length).toBeGreaterThan(0);
    for (const projection of dashboard.projections) {
      if (projection.status === 'insufficient_data') {
        expect(projection).toMatchObject({ projectedValue: null, confidence: null });
      }
    }
  });

  it('expõe linha do tempo real, filtrada e paginada, sem JSON bruto', async () => {
    const created = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-projeto-linha' },
      json: { title: 'Projeto da linha do tempo', status: 'active' },
    });
    expect(created.status).toBe(201);
    const projectId = (await bodyOf<Envelope<{ id: string }>>(created)).data.id;
    const second = await client.request('/projects', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-projeto-linha-2' },
      json: { title: 'Segundo projeto da linha do tempo', status: 'planned' },
    });
    expect(second.status).toBe(201);
    const secondProjectId = (await bodyOf<Envelope<{ id: string }>>(second)).data.id;
    expect(secondProjectId).not.toBe(projectId);

    const firstPage = await bodyOf<Envelope<TimelineEventDto[]>>(
      await client.request('/intelligence/timeline?area=projects&kind=project&limit=1'),
    );
    expect(firstPage.data).toHaveLength(1);
    expect(firstPage.data[0]).toMatchObject({
      area: 'projects',
      kind: 'project',
      detail: 'create',
    });
    expect(Object.keys(firstPage.data[0] ?? {}).sort()).toEqual([
      'area',
      'detail',
      'entityId',
      'href',
      'id',
      'kind',
      'occurredAt',
      'status',
      'title',
    ]);
    expect(firstPage.meta.hasMore).toBe(true);
    expect(firstPage.meta.nextCursor).toMatch(/^event:/);

    const secondPage = await bodyOf<Envelope<TimelineEventDto[]>>(
      await client.request(
        `/intelligence/timeline?area=projects&limit=1&cursor=${encodeURIComponent(firstPage.meta.nextCursor ?? '')}`,
      ),
    );
    expect(secondPage.data.some((item) => item.entityId === projectId)).toBe(true);
    const filtered = await bodyOf<Envelope<TimelineEventDto[]>>(
      await client.request('/intelligence/timeline?area=reviews'),
    );
    expect(filtered.data).toEqual([]);
  });

  it('salva revisão com idempotência, preserva snapshot e versiona reflexões', async () => {
    const computed = await getComputed();
    expect(computed).toMatchObject({
      status: 'computed',
      weekStart: currentWeek,
      weekEnd: shift(currentWeek, 6),
      timezone: TIMEZONE,
    });
    expect(computed.saved).toBeNull();
    expect(computed.snapshot.sections.happened.length).toBeGreaterThan(0);

    const first = await client.request('/intelligence/reviews', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-revisao-1' },
      json: {
        weekStart: currentWeek,
        timezone: TIMEZONE,
        reflections: { worked: 'Reflexão privada de teste' },
      },
    });
    expect(first.status).toBe(201);
    const saved = (await bodyOf<Envelope<ReviewDto>>(first)).data;
    expect(saved).toMatchObject({
      version: 1,
      status: 'saved',
      weekStart: currentWeek,
      timezone: TIMEZONE,
      reflections: { worked: 'Reflexão privada de teste' },
    });
    // O snapshot é recalculado no salvamento; apenas o instante de geração muda.
    expect(saved.snapshot).toMatchObject({
      schemaVersion: 1,
      weekStart: computed.snapshot.weekStart,
      weekEnd: computed.snapshot.weekEnd,
      periods: computed.snapshot.periods,
      sections: computed.snapshot.sections,
    });

    const replay = await client.request('/intelligence/reviews', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-revisao-1' },
      json: {
        weekStart: currentWeek,
        timezone: TIMEZONE,
        reflections: { worked: 'Reflexão privada de teste' },
      },
    });
    expect(replay.status).toBe(201);
    expect(replay.headers.get('Idempotent-Replayed')).toBe('true');
    expect((await bodyOf<Envelope<ReviewDto>>(replay)).data.id).toBe(saved.id);

    const duplicate = await client.request('/intelligence/reviews', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-revisao-2' },
      json: { weekStart: currentWeek, timezone: TIMEZONE },
    });
    expect(duplicate.status).toBe(409);

    const snapshotBefore = JSON.stringify(saved.snapshot);
    const updated = await client.request(`/intelligence/reviews/saved/${saved.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'intel-update-1', 'If-Match': '1' },
      json: { reflections: { learned: 'Aprendizado registrado' }, version: 1 },
    });
    expect(updated.status).toBe(200);
    const after = (await bodyOf<Envelope<ReviewDto>>(updated)).data;
    expect(after).toMatchObject({
      version: 2,
      status: 'updated',
      reflections: { learned: 'Aprendizado registrado' },
    });
    expect(JSON.stringify(after.snapshot)).toBe(snapshotBefore);

    const stale = await client.request(`/intelligence/reviews/saved/${saved.id}`, {
      method: 'PATCH',
      headers: { 'Idempotency-Key': 'intel-update-2', 'If-Match': '1' },
      json: { reflections: { focus: 'Foco' }, version: 1 },
    });
    expect(stale.status).toBe(409);
    expect((await client.request(`/intelligence/reviews/saved/${saved.id}`)).status).toBe(200);
    expect((await client.request('/intelligence/reviews/saved/revisao-inexistente')).status).toBe(
      404,
    );
  });

  it('registra auditoria sem reflexões pessoais e mantém histórico paginado', async () => {
    const marker = 'SEGREDO_PESSOAL_NAO_AUDITAVEL';
    const savedResponse = await client.request('/intelligence/reviews', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-audit-1' },
      json: {
        weekStart: currentWeek,
        timezone: TIMEZONE,
        reflections: { worked: marker },
      },
    });
    expect(savedResponse.status).toBe(201);
    const saved = (await bodyOf<Envelope<ReviewDto>>(savedResponse)).data;

    const previousWeek = shift(currentWeek, -7);
    const older = await client.request('/intelligence/reviews', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'intel-audit-2' },
      json: { weekStart: previousWeek, timezone: TIMEZONE },
    });
    expect(older.status).toBe(201);

    const audit = await all<{ action: string; afterJson: string | null }>(
      "SELECT action, after_json AS afterJson FROM audit_log WHERE entity_type = 'weekly_review' ORDER BY id ASC",
    );
    expect(audit).toHaveLength(2);
    expect(audit.every((row) => row.action === 'create')).toBe(true);
    expect(audit.some((row) => (row.afterJson ?? '').includes(marker))).toBe(false);

    const list = await bodyOf<Envelope<ReviewDto[]>>(
      await client.request('/intelligence/reviews/saved?limit=1'),
    );
    expect(list.data).toHaveLength(1);
    expect(list.data[0]?.weekStart).toBe(currentWeek);
    expect(list.meta.hasMore).toBe(true);
    const next = await bodyOf<Envelope<ReviewDto[]>>(
      await client.request(
        `/intelligence/reviews/saved?limit=1&cursor=${encodeURIComponent(list.meta.nextCursor ?? '')}`,
      ),
    );
    expect(next.data[0]?.weekStart).toBe(previousWeek);
    expect(next.data[0]?.id).not.toBe(saved.id);
  });
});
