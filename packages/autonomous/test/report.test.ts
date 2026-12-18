import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMissionReport, writeMissionReport } from '../src/report.js';

describe('report', () => {
  it('gera relatório sanitizado com campos obrigatórios', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-report-'));
    const report = buildMissionReport({
      mission: {
        id: 'M1',
        title: 'T',
        objective: 'O',
        justification: 'J',
        priority: 1,
        dependencies: [],
        scope: [],
        acceptanceCriteria: ['A1'],
        safetyLimits: [],
        validation: [],
        maxAttempts: 1,
        timeoutMs: 1000,
      },
      record: {
        missionId: 'M1',
        attempt: 1,
        startedAt: '2026-01-01T00:00:00.000Z',
        finishedAt: '2026-01-01T00:00:01.000Z',
        status: 'failed',
        sessionId: 'ses_1',
        model: 'opencode/big-pickle',
        exitCode: 1,
        error: 'token=ghp_abcdefghijklmnopqrstuvwxyz123456',
        cost: { measured: false, note: 'não informado' },
        gitDiff: {
          before: { capturedAt: '', status: '', files: [] },
          after: { capturedAt: '', status: ' M x.ts\n', files: [{ status: ' M', path: 'x.ts' }] },
          preExisting: [],
          missionChanges: ['x.ts'],
          unexpectedChanges: [],
          added: [],
          modified: ['x.ts'],
          removed: [],
        },
      },
      validation: {
        ok: false,
        checks: [{ name: 'c1', ok: false, detail: 'bad', command: 'cmd', exitCode: 1 }],
        forbiddenChanges: [],
      },
      correctionAttempts: 0,
      nextAction: 'Reavaliar',
    });
    const file = writeMissionReport(dir, report);
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(saved.missionId).toBe('M1');
    expect(saved.sessionId).toBe('ses_1');
    expect(saved.qualityGate).toBe('failed');
    expect(String(saved.errors)).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz123456');
    expect(String(saved.errors)).toContain('[REDACTED]');
    rmSync(dir, { recursive: true, force: true });
  });
});
