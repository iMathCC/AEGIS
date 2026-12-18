import { readFileSync, existsSync } from 'node:fs';
import type { MissionDefinition, OrchestratorState } from './types.ts';

export function loadMissions(file: string): MissionDefinition[] {
  if (!existsSync(file)) return [];
  const raw = readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) throw new Error('Missions file must be a JSON array');
  return parsed.map((m, i) => validateMission(m, i));
}

function validateMission(value: unknown, index: number): MissionDefinition {
  if (!value || typeof value !== 'object') throw new Error(`Mission ${index} inválida`);
  const m = value as Record<string, unknown>;
  for (const key of ['id', 'title', 'objective']) {
    if (typeof m[key] !== 'string' || !(m[key] as string).trim()) {
      throw new Error(`Mission ${index}: campo ${key} obrigatório`);
    }
  }
  return {
    id: String(m.id),
    title: String(m.title),
    objective: String(m.objective),
    justification: String(m.justification ?? ''),
    priority: typeof m.priority === 'number' ? m.priority : 100,
    dependencies: Array.isArray(m.dependencies) ? m.dependencies.map(String) : [],
    scope: Array.isArray(m.scope) ? m.scope.map(String) : [],
    acceptanceCriteria: Array.isArray(m.acceptanceCriteria) ? m.acceptanceCriteria.map(String) : [],
    safetyLimits: Array.isArray(m.safetyLimits) ? m.safetyLimits.map(String) : [],
    validation: Array.isArray(m.validation) ? m.validation.map(String) : [],
    prompt: typeof m.prompt === 'string' ? m.prompt : undefined,
    localCommand: typeof m.localCommand === 'string' ? m.localCommand : undefined,
    maxAttempts: typeof m.maxAttempts === 'number' ? m.maxAttempts : 2,
    timeoutMs: typeof m.timeoutMs === 'number' ? m.timeoutMs : 600_000,
  };
}

export function selectNextMission(
  missions: MissionDefinition[],
  state: OrchestratorState,
): MissionDefinition | null {
  const completed = new Set(state.completedMissionIds);
  const blocked = new Set(state.blockedMissionIds);
  const failed = new Set(state.failedMissionIds);
  const interrupted = new Set(state.interruptedMissionIds ?? []);
  const eligible = missions
    .filter((m) => !completed.has(m.id))
    .filter((m) => !blocked.has(m.id))
    .filter((m) => !failed.has(m.id))
    .filter((m) => !interrupted.has(m.id))
    .filter((m) => m.dependencies.every((d) => completed.has(d)))
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return eligible[0] ?? null;
}
