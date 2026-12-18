import { sanitizeAuditJson } from '@personal-os/db';
import { beforeEach, describe, expect, it } from 'vitest';
import seedSql from '../../../../packages/db/src/seed.sql?raw';
import { all, applyCurrentSchema, executeSql, resetDatabase } from '../db/helpers';
import { performSetup, type Client } from '../auth/helpers';

const AREA_ID = '01a1fb52-074d-7043-a390-7ce33d475268';
const SENSITIVE = 'Dado pessoal sigiloso de teste';

describe('minimização de snapshots de auditoria', () => {
  let client: Client;

  beforeEach(async () => {
    await resetDatabase();
    await applyCurrentSchema();
    await executeSql(seedSql);
    client = (await performSetup()).client;
  }, 30_000);

  it('remove texto livre e limita títulos sem perder identificadores', () => {
    const sanitized = sanitizeAuditJson(
      JSON.stringify({
        id: 'entidade-1',
        status: 'active',
        title: 'x'.repeat(500),
        description: SENSITIVE,
        notes: SENSITIVE,
        topic: SENSITIVE,
        name: SENSITIVE,
        reason: SENSITIVE,
        nested: { importance: 3, changeNote: SENSITIVE },
      }),
    );
    expect(sanitized).not.toContain(SENSITIVE);
    const parsed = JSON.parse(sanitized ?? '{}') as Record<string, unknown>;
    expect(parsed).toMatchObject({ id: 'entidade-1', status: 'active', nested: { importance: 3 } });
    expect((parsed.title as string).length).toBe(200);
    expect(sanitizeAuditJson('{invalido')).toBeNull();
  });

  it('não grava descrição nem nome de planejamento em novos eventos', async () => {
    const create = await client.request('/planning/areas', {
      method: 'POST',
      json: { areaId: AREA_ID, importance: 4, description: SENSITIVE },
      headers: { 'Idempotency-Key': 'auditoria-area-1' },
    });
    expect(create.status).toBe(201);

    const update = await client.request(`/planning/areas/${AREA_ID}`, {
      method: 'PATCH',
      json: { description: `${SENSITIVE} atualizado`, importance: 5 },
      headers: { 'Idempotency-Key': 'auditoria-area-2', 'If-Match': '1' },
    });
    expect(update.status).toBe(200);

    const cycle = await client.request('/planning/cycles', {
      method: 'POST',
      json: {
        name: SENSITIVE,
        startDate: '2026-11-23',
        endDate: '2026-12-20',
      },
      headers: { 'Idempotency-Key': 'auditoria-ciclo-1' },
    });
    expect(cycle.status).toBe(201);

    const audits = await all<{ entity_type: string; after_json: string }>(
      "SELECT entity_type, after_json FROM audit_log WHERE entity_type IN ('strategic_area', 'planning_cycle')",
    );
    expect(audits.length).toBe(3);
    for (const audit of audits) {
      expect(audit.after_json).not.toContain(SENSITIVE);
      expect(() => JSON.parse(audit.after_json)).not.toThrow();
    }
    expect(audits.some((audit) => audit.after_json.includes('"importance":5'))).toBe(true);
    expect(audits.some((audit) => audit.after_json.includes('"status":"planned"'))).toBe(true);
  });

  it('preserva título limitado da linha do tempo sem copiar notas da sessão', async () => {
    // O contrato limita o tópico a 192 caracteres para caber em `Estudo: ${topic}`.
    const largeTitle = 'T'.repeat(192);
    const session = await client.request('/studies/sessions', {
      method: 'POST',
      json: {
        topic: largeTitle,
        startedAt: '2026-11-21T02:30:00.000Z',
        timezone: 'UTC',
        durationMinutes: 45,
        notes: SENSITIVE,
      },
      headers: { 'Idempotency-Key': 'auditoria-sessao-1' },
    });
    expect(session.status).toBe(201);

    const rows = await all<{ after_json: string }>(
      "SELECT after_json FROM audit_log WHERE entity_type = 'study_session' AND action = 'create'",
    );
    expect(rows).toHaveLength(1);
    const snapshot = JSON.parse(rows[0]?.after_json ?? '{}') as Record<string, unknown>;
    expect(snapshot.notes).toBeUndefined();
    expect(snapshot.topic).toBeUndefined();
    expect(snapshot.title).toBe(largeTitle);
    expect(rows[0]?.after_json).not.toContain(SENSITIVE);

    const stored = await all<{ notes: string }>('SELECT notes FROM study_sessions');
    expect(stored[0]?.notes).toBe(SENSITIVE);
    expect(
      await all<{ id: string }>("SELECT id FROM audit_log WHERE entity_type = 'study_session'"),
    ).toHaveLength(1);
  });
});
