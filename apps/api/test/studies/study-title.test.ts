import {
  EVENT_TITLE_MAX_LENGTH,
  STUDY_EVENT_TITLE_PREFIX,
  STUDY_TOPIC_MAX_LENGTH,
  createStudySessionRequestSchema,
  studyEventTitle,
} from '@personal-os/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { all, applyCurrentSchema, executeSql, resetDatabase, run } from '../db/helpers';
import { bodyOf, performSetup, type Client } from '../auth/helpers';

const STARTED_AT = '2026-11-23T12:00:00.000Z';
const payload = (topic: string) => ({
  topic,
  startedAt: STARTED_AT,
  timezone: 'UTC',
  durationMinutes: 30,
});

describe('limite coerente do título de estudos', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('valida mínimo, limite, excesso, acentos e Unicode no contrato compartilhado', () => {
    expect(STUDY_TOPIC_MAX_LENGTH).toBe(192);
    expect(STUDY_EVENT_TITLE_PREFIX.length).toBe(8);
    expect(EVENT_TITLE_MAX_LENGTH).toBe(200);

    const atLimit = 'T'.repeat(STUDY_TOPIC_MAX_LENGTH);
    const accented = 'çãoé'.repeat(48);
    const emoji = '🚀'.repeat(96);
    for (const topic of ['T', atLimit, accented, emoji]) {
      expect(createStudySessionRequestSchema.safeParse(payload(topic)).success).toBe(true);
      expect(Array.from(studyEventTitle(topic)).length).toBeLessThanOrEqual(EVENT_TITLE_MAX_LENGTH);
    }
    expect(createStudySessionRequestSchema.safeParse(payload('')).success).toBe(false);
    expect(
      createStudySessionRequestSchema.safeParse(payload('T'.repeat(STUDY_TOPIC_MAX_LENGTH + 1)))
        .success,
    ).toBe(false);
    expect(() => studyEventTitle('T'.repeat(STUDY_TOPIC_MAX_LENGTH + 1))).toThrow(RangeError);
  });

  it('aceita o maior tópico e grava o título exatamente no limite do evento', async () => {
    const topic = 'T'.repeat(STUDY_TOPIC_MAX_LENGTH);
    const response = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'titulo-limite' },
      json: payload(topic),
    });
    expect(response.status).toBe(201);

    const events = await all<{ title: string }>('SELECT title FROM events');
    expect(events).toHaveLength(1);
    expect(events[0]?.title).toBe(`${STUDY_EVENT_TITLE_PREFIX}${topic}`);
    expect(Array.from(events[0]?.title ?? '').length).toBe(EVENT_TITLE_MAX_LENGTH);
  });

  it('rejeita acima do limite com 400, orientação e nenhum efeito persistido', async () => {
    const response = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'titulo-acima-limite' },
      json: payload('T'.repeat(STUDY_TOPIC_MAX_LENGTH + 1)),
    });
    expect(response.status).toBe(400);
    const error = await bodyOf<{
      error: { code: string; message: string; details: { issues: { message: string }[] } };
    }>(response);
    expect(error.error.code).toBe('VALIDATION_ERROR');
    expect(error.error.details.issues.some((issue) => issue.message.includes('192'))).toBe(true);

    expect(await all<{ id: string }>('SELECT id FROM study_sessions')).toEqual([]);
    expect(await all<{ id: string }>('SELECT id FROM events')).toEqual([]);
    expect(
      await all<{ key: string }>(
        "SELECT key FROM idempotency_key_reservations WHERE key LIKE '%titulo-acima-limite'",
      ),
    ).toEqual([]);
  });

  it('preserva acentos e emoji sem truncar o título exibido', async () => {
    const accented = 'çãoé'.repeat(48);
    const first = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'titulo-acentuado' },
      json: payload(accented),
    });
    expect(first.status).toBe(201);

    const second = await client.request('/studies/sessions', {
      method: 'POST',
      headers: { 'Idempotency-Key': 'titulo-emoji' },
      json: payload('🚀'.repeat(96)),
    });
    expect(second.status).toBe(201);

    const titles = (await all<{ title: string }>('SELECT title FROM events')).map(
      (event) => event.title,
    );
    expect(titles).toContain(`${STUDY_EVENT_TITLE_PREFIX}${accented}`);
    expect(titles).toContain(`${STUDY_EVENT_TITLE_PREFIX}${'🚀'.repeat(96)}`);
    expect(titles.every((title) => Array.from(title).length <= EVENT_TITLE_MAX_LENGTH)).toBe(true);
  });

  it('continua lendo sessões legadas com tópico de 200 caracteres', async () => {
    const legacyTopic = 'L'.repeat(200);
    const sessionId = '01a1fb52-074d-7043-a390-6e59235799d4';
    await run(
      'INSERT INTO study_sessions (id, topic, started_at, local_date, timezone, duration_minutes, source_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      sessionId,
      legacyTopic,
      STARTED_AT,
      '2026-11-23',
      'UTC',
      30,
      'src_manual',
    );

    const response = await client.request(`/studies/sessions/${sessionId}`);
    expect(response.status).toBe(200);
    const body = await bodyOf<{ data: { session: { topic: string } } }>(response);
    expect(body.data.session.topic).toBe(legacyTopic);
  });
});
