import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { InterruptedMissionResolution, MissionRunRecord, OrchestratorState } from './types.ts';

export function nowIso(): string {
  return new Date().toISOString();
}

export function createInitialState(): OrchestratorState {
  const now = nowIso();
  return {
    version: 1,
    status: 'idle',
    createdAt: now,
    updatedAt: now,
    sessionMissionCount: 0,
    completedMissionIds: [],
    failedMissionIds: [],
    blockedMissionIds: [],
    interruptedMissionIds: [],
    interruptedResolutions: {},
    runs: [],
    consecutiveNoProgress: 0,
    consecutiveFailures: 0,
    totalMissionsCompleted: 0,
    totalMissionsFailed: 0,
  };
}

export function loadState(file: string): OrchestratorState {
  if (!existsSync(file)) return createInitialState();
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw) as Partial<OrchestratorState>;
  if (parsed.version !== 1) throw new Error(`Unsupported state version: ${String(parsed.version)}`);
  return {
    ...createInitialState(),
    ...parsed,
    completedMissionIds: parsed.completedMissionIds ?? [],
    failedMissionIds: parsed.failedMissionIds ?? [],
    blockedMissionIds: parsed.blockedMissionIds ?? [],
    interruptedMissionIds: parsed.interruptedMissionIds ?? [],
    interruptedResolutions: (parsed.interruptedResolutions ?? {}) as Record<
      string,
      InterruptedMissionResolution
    >,
    runs: parsed.runs ?? [],
    sessionMissionCount: parsed.sessionMissionCount ?? 0,
    consecutiveFailures: parsed.consecutiveFailures ?? 0,
  };
}

export function saveState(file: string, state: OrchestratorState): OrchestratorState {
  const next: OrchestratorState = { ...state, updatedAt: nowIso(), lastCheckpointAt: nowIso() };
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  renameSync(tmp, file);
  return next;
}

export function appendRun(state: OrchestratorState, run: MissionRunRecord): OrchestratorState {
  return { ...state, runs: [...state.runs, run] };
}

export function markMissionCompleted(
  state: OrchestratorState,
  missionId: string,
): OrchestratorState {
  const completedMissionIds = state.completedMissionIds.includes(missionId)
    ? state.completedMissionIds
    : [...state.completedMissionIds, missionId];
  return {
    ...state,
    completedMissionIds,
    failedMissionIds: state.failedMissionIds.filter((id) => id !== missionId),
    blockedMissionIds: state.blockedMissionIds.filter((id) => id !== missionId),
    interruptedMissionIds: state.interruptedMissionIds.filter((id) => id !== missionId),
    totalMissionsCompleted: state.totalMissionsCompleted + 1,
    consecutiveNoProgress: 0,
    consecutiveFailures: 0,
    lastError: undefined,
  };
}

export function markMissionFailed(
  state: OrchestratorState,
  missionId: string,
  error: string,
): OrchestratorState {
  const failedMissionIds = state.failedMissionIds.includes(missionId)
    ? state.failedMissionIds
    : [...state.failedMissionIds, missionId];
  return {
    ...state,
    failedMissionIds,
    totalMissionsFailed: state.totalMissionsFailed + 1,
    consecutiveNoProgress: state.consecutiveNoProgress + 1,
    consecutiveFailures: state.consecutiveFailures + 1,
    lastError: error,
  };
}

export function markMissionBlocked(
  state: OrchestratorState,
  missionId: string,
  error: string,
): OrchestratorState {
  const blockedMissionIds = state.blockedMissionIds.includes(missionId)
    ? state.blockedMissionIds
    : [...state.blockedMissionIds, missionId];
  return {
    ...state,
    blockedMissionIds,
    consecutiveNoProgress: state.consecutiveNoProgress + 1,
    consecutiveFailures: state.consecutiveFailures + 1,
    lastError: error,
  };
}

export function markMissionInterrupted(
  state: OrchestratorState,
  missionId: string,
  error: string,
): OrchestratorState {
  const interruptedMissionIds = state.interruptedMissionIds.includes(missionId)
    ? state.interruptedMissionIds
    : [...state.interruptedMissionIds, missionId];
  return {
    ...state,
    interruptedMissionIds,
    consecutiveNoProgress: state.consecutiveNoProgress + 1,
    lastError: error,
  };
}
