import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  appendRun,
  createInitialState,
  loadState,
  markMissionCompleted,
  markMissionFailed,
  saveState,
} from '../src/state.js';

describe('state', () => {
  it('persiste e recupera estado', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pos-auto-'));
    const file = join(dir, 'state.json');
    const s1 = saveState(file, createInitialState());
    const s2 = loadState(file);
    expect(s2.version).toBe(1);
    expect(s2.status).toBe(s1.status);
    rmSync(dir, { recursive: true, force: true });
  });

  it('marca conclusão e falha', () => {
    let s = createInitialState();
    s = appendRun(s, { missionId: 'm1', attempt: 1, startedAt: 'a', status: 'accepted' });
    s = markMissionCompleted(s, 'm1');
    expect(s.completedMissionIds).toContain('m1');
    expect(s.totalMissionsCompleted).toBe(1);
    s = markMissionFailed(s, 'm2', 'erro');
    expect(s.failedMissionIds).toContain('m2');
    expect(s.consecutiveNoProgress).toBe(1);
  });
});
