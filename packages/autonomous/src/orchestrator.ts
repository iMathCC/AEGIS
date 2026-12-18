import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { captureGitSnapshot } from './git-snapshot.ts';
import {
  acquireLock,
  getLockStatus,
  LockError,
  recoverLock,
  releaseLock,
  updateLock,
} from './lock.ts';
import { runOpenCode } from './opencode-adapter.ts';
import { loadMissions, selectNextMission } from './planner.ts';
import { buildMissionReport, writeMissionReport } from './report.ts';
import { runQualityGate, type CommandCheck } from './quality-gate.ts';
import { checkCommandSafety } from './safety.ts';
import {
  appendRun,
  loadState,
  markMissionBlocked,
  markMissionCompleted,
  markMissionFailed,
  nowIso,
  saveState,
} from './state.ts';
import type {
  InterruptedDecision,
  InterruptedMissionResolution,
  LockInfo,
  MissionDefinition,
  MissionRunRecord,
  OrchestratorConfig,
  OrchestratorState,
  RunMissionResult,
} from './types.ts';

export function defaultConfig(repoRoot: string): OrchestratorConfig {
  return {
    repoRoot: resolve(repoRoot),
    stateFile: resolve(repoRoot, '.autonomous/state.json'),
    missionsFile: resolve(repoRoot, 'docs/autonomous/missions.json'),
    logFile: resolve(repoRoot, '.autonomous/orchestrator.log'),
    lockFile: resolve(repoRoot, '.autonomous/orchestrator.lock'),
    reportsDir: resolve(repoRoot, '.autonomous/reports'),
    maxAttemptsPerMission: 2,
    maxMissionRuntimeMs: 10 * 60_000,
    maxSessionRuntimeMs: 30 * 60_000,
    maxConsecutiveNoProgress: 3,
    maxConsecutiveFailures: 3,
    maxMissionsPerSession: 5,
    missionIntervalMs: 0,
    autoPauseOnFailure: false,
    dryRun: false,
    allowedWriteRoots: [resolve(repoRoot), '/tmp/opencode'],
    forbiddenPathPatterns: [],
    forbiddenCommandPatterns: [],
  };
}

export function ensureState(config: OrchestratorConfig): OrchestratorState {
  const state = loadState(config.stateFile);
  return saveState(config.stateFile, state);
}

function log(config: OrchestratorConfig, message: string, extra?: unknown): void {
  mkdirSync(dirname(config.logFile), { recursive: true });
  const line = JSON.stringify({
    ts: nowIso(),
    message,
    ...(extra === undefined ? {} : { extra }),
  });
  appendFileSync(config.logFile, line + '\n', 'utf8');
}

function checksFromMission(mission: MissionDefinition, cwd: string): CommandCheck[] {
  return mission.validation.map((cmd, i) => {
    const parts = cmd.split(/\s+/).filter(Boolean);
    return {
      name: `validation-${i + 1}`,
      command: parts[0] ?? 'true',
      args: parts.slice(1),
      cwd,
      timeoutMs: Math.min(mission.timeoutMs, 120_000),
    };
  });
}

export function getLockInfo(config: OrchestratorConfig) {
  return getLockStatus(config.lockFile);
}

export function acquireOrchestratorLock(config: OrchestratorConfig, sessionId?: string): LockInfo {
  const lock = acquireLock(config.lockFile, config.repoRoot, sessionId);
  const state = ensureState(config);
  saveState(config.stateFile, { ...state, lastLockSessionId: lock.sessionId });
  return lock;
}

export function releaseOrchestratorLock(config: OrchestratorConfig, sessionId?: string): void {
  try {
    releaseLock(config.lockFile, sessionId);
  } catch (err) {
    // If lock is already gone or belongs to us in a weird state, log but don't crash normal flow.
    if (err instanceof LockError && err.code === 'LOCK_INVALID') return;
    throw err;
  }
}

export function recoverOrchestratorLock(config: OrchestratorConfig, force = false) {
  const result = recoverLock(config.lockFile, force);
  if (result.recovered) {
    const state = ensureState(config);
    if (state.status === 'running') {
      const currentMissionId = state.currentMissionId;
      const runs = [...state.runs];
      const last = runs[runs.length - 1];
      if (last && last.status === 'running') {
        runs[runs.length - 1] = {
          ...last,
          status: 'interrupted',
          finishedAt: nowIso(),
          error:
            last.error ??
            'Processo interrompido durante execução. Resultado desconhecido; revalidação manual necessária antes de reenviar.',
        };
      }
      const interruptedMissionIds =
        currentMissionId && !state.interruptedMissionIds.includes(currentMissionId)
          ? [...state.interruptedMissionIds, currentMissionId]
          : state.interruptedMissionIds;
      saveState(config.stateFile, {
        ...state,
        runs,
        status: 'idle',
        currentMissionId: undefined,
        currentAttempt: undefined,
        interruptedMissionIds,
        consecutiveNoProgress: state.consecutiveNoProgress + 1,
        lastError: `Lock recuperado explicitamente: ${result.reason}. Missão anterior marcada como interrompida; revalidação manual necessária.`,
        lastStopReason: 'lock-recovered',
      });
    } else {
      saveState(config.stateFile, {
        ...state,
        lastError: `Lock recuperado explicitamente: ${result.reason}`,
        lastStopReason: 'lock-recovered',
      });
    }
    log(config, 'lock recovered', result);
  }
  return result;
}

function withLock<T>(
  config: OrchestratorConfig,
  fn: (lock: LockInfo) => Promise<T> | T,
): Promise<T> {
  return Promise.resolve().then(async () => {
    const lock = acquireOrchestratorLock(config);
    let released = false;
    const cleanup = (signal: string) => {
      if (released) return;
      try {
        updateLock(config.lockFile, { state: 'interrupted' });
      } catch {
        // best-effort lock update
      }
      try {
        const state = loadState(config.stateFile);
        saveState(config.stateFile, {
          ...state,
          status: 'idle',
          lastError: `Interrompido por ${signal}`,
          lastStopReason: signal,
          currentMissionId: undefined,
          currentAttempt: undefined,
        });
      } catch {
        // best-effort state checkpoint
      }
      try {
        releaseLock(config.lockFile, lock.sessionId);
        released = true;
      } catch {
        // best-effort lock release
      }
    };
    const onSigint = () => {
      cleanup('SIGINT');
      process.exit(130);
    };
    const onSigterm = () => {
      cleanup('SIGTERM');
      process.exit(143);
    };
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
    try {
      return await fn(lock);
    } finally {
      process.off('SIGINT', onSigint);
      process.off('SIGTERM', onSigterm);
      if (!released) {
        try {
          releaseOrchestratorLock(config, lock.sessionId);
        } catch (err) {
          log(config, 'lock release failed', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  });
}

export async function runNextMission(
  config: OrchestratorConfig,
  options: { lock?: LockInfo } = {},
): Promise<{
  state: OrchestratorState;
  result?: RunMissionResult;
  message: string;
}> {
  const run = async (lock: LockInfo) => runNextMissionWithLock(config, lock);
  if (options.lock) return run(options.lock);
  return withLock(config, run);
}

async function runNextMissionWithLock(
  config: OrchestratorConfig,
  lock: LockInfo,
): Promise<{ state: OrchestratorState; result?: RunMissionResult; message: string }> {
  let state = ensureState(config);
  if (state.status === 'paused' || state.status === 'stopped' || state.status === 'blocked') {
    return { state, message: `Orquestrador em estado ${state.status}` };
  }
  if (state.status === 'completed') return { state, message: 'Orquestrador completo' };

  const now = Date.now();
  if (!state.sessionStartedAt) {
    state = saveState(config.stateFile, {
      ...state,
      sessionStartedAt: nowIso(),
      sessionDeadlineAt: new Date(now + config.maxSessionRuntimeMs).toISOString(),
      sessionMissionCount: 0,
    });
  }
  const deadline = state.sessionDeadlineAt ? Date.parse(state.sessionDeadlineAt) : 0;
  if (deadline && now > deadline) {
    state = saveState(config.stateFile, {
      ...state,
      status: 'paused',
      lastStopReason: 'session-time-limit',
      lastError: 'Limite de tempo da sessão atingido.',
    });
    return { state, message: 'Limite de tempo da sessão atingido' };
  }
  if (state.sessionMissionCount >= config.maxMissionsPerSession) {
    state = saveState(config.stateFile, {
      ...state,
      status: 'paused',
      lastStopReason: 'session-mission-limit',
      lastError: 'Limite de missões da sessão atingido.',
    });
    return { state, message: 'Limite de missões da sessão atingido' };
  }
  if (state.consecutiveNoProgress >= config.maxConsecutiveNoProgress) {
    state = saveState(config.stateFile, {
      ...state,
      status: 'blocked',
      lastStopReason: 'no-progress-limit',
      lastError: 'Limite de no-progress atingido.',
    });
    return { state, message: 'Bloqueado por no-progress' };
  }
  if (state.consecutiveFailures >= config.maxConsecutiveFailures) {
    state = saveState(config.stateFile, {
      ...state,
      status: state.status === 'running' ? 'blocked' : state.status,
      lastStopReason: 'failure-limit',
      lastError: 'Limite de falhas consecutivas atingido.',
    });
    if (state.status === 'blocked')
      return { state, message: 'Bloqueado por limite de falhas consecutivas' };
  }

  const missions = loadMissions(config.missionsFile);
  const mission = selectNextMission(missions, state);
  if (!mission) {
    state = saveState(config.stateFile, {
      ...state,
      status: 'completed',
      currentMissionId: undefined,
      currentAttempt: undefined,
      lastStopReason: 'no-eligible-mission',
    });
    return { state, message: 'Nenhuma missão elegível' };
  }

  const maxAttempts = Math.min(mission.maxAttempts, config.maxAttemptsPerMission);
  let attempt = (state.runs.filter((r) => r.missionId === mission.id).length ?? 0) + 1;
  let lastResult: RunMissionResult | undefined;

  while (attempt <= maxAttempts) {
    const gitBefore = captureGitSnapshot(config.repoRoot);
    state = saveState(config.stateFile, {
      ...state,
      status: 'running',
      currentMissionId: mission.id,
      currentAttempt: attempt,
    });
    log(config, 'mission start', { missionId: mission.id, attempt, lock: lock.sessionId });

    const startedAt = nowIso();
    const record: MissionRunRecord = {
      missionId: mission.id,
      attempt,
      startedAt,
      status: 'running',
      model: mission.localCommand ? 'local-command' : process.env.OPENCODE_AUTONOMOUS_MODEL,
    };

    try {
      if (mission.localCommand) {
        const safety = checkCommandSafety(
          mission.localCommand,
          config.forbiddenCommandPatterns.map((p) => new RegExp(p, 'i')),
        );
        if (!safety.ok) throw new Error(safety.reason);
        const validation = runQualityGate({
          repoRoot: config.repoRoot,
          checks: [
            {
              name: 'mission-command',
              command: mission.localCommand.split(/\s+/)[0] ?? 'true',
              args: mission.localCommand.split(/\s+/).slice(1),
              cwd: config.repoRoot,
              timeoutMs: Math.min(mission.timeoutMs, config.maxMissionRuntimeMs),
            },
            ...checksFromMission(mission, config.repoRoot),
          ],
          gitBefore,
          allowedScope: mission.scope,
          forbiddenPathPatterns: config.forbiddenPathPatterns.map((p) => new RegExp(p, 'i')),
        });
        const cmdCheck = validation.checks[0];
        record.exitCode = cmdCheck?.exitCode ?? null;
        record.validation = validation;
        record.gitDiff = validation.gitDiff;
        record.filesChanged = validation.gitDiff?.missionChanges ?? [];
        record.status = validation.ok ? 'accepted' : 'failed';
        record.summary = validation.ok
          ? 'Comando local concluído com validação ok'
          : 'Validação falhou';
        if (!validation.ok) {
          record.error =
            validation.forbiddenChanges[0] ??
            validation.checks.find((c) => !c.ok)?.detail?.slice(-500) ??
            'validation failed';
        }
      } else {
        const prompt = mission.prompt ?? mission.objective;
        const safety = checkCommandSafety(
          prompt,
          config.forbiddenCommandPatterns.map((p) => new RegExp(p, 'i')),
        );
        if (!safety.ok) throw new Error(safety.reason);
        const op = await runOpenCode({
          cwd: config.repoRoot,
          prompt,
          title: `autonomous:${mission.id}`,
          timeoutMs: Math.min(mission.timeoutMs, config.maxMissionRuntimeMs),
          model: process.env.OPENCODE_AUTONOMOUS_MODEL ?? 'opencode/big-pickle',
        });
        record.sessionId = op.sessionId;
        record.model = op.model;
        record.exitCode = op.exitCode;
        record.summary = op.text?.slice(0, 500);
        record.cost = op.cost;
        if (!op.ok) {
          record.status = 'failed';
          record.error = op.error ?? op.stderr?.slice(-500) ?? 'opencode failed';
        }
        const validation = runQualityGate({
          repoRoot: config.repoRoot,
          checks: checksFromMission(mission, config.repoRoot),
          gitBefore,
          allowedScope: mission.scope,
          forbiddenPathPatterns: config.forbiddenPathPatterns.map((p) => new RegExp(p, 'i')),
        });
        record.validation = validation;
        record.gitDiff = validation.gitDiff;
        record.filesChanged = validation.gitDiff?.missionChanges ?? [];
        if (op.ok) {
          record.status = validation.ok ? 'accepted' : 'failed';
          if (!validation.ok) {
            record.error =
              validation.forbiddenChanges[0] ??
              validation.checks.find((c) => !c.ok)?.detail?.slice(-500) ??
              'validation failed';
          }
        }
      }
    } catch (err) {
      record.status = 'failed';
      record.error = err instanceof Error ? err.message : String(err);
      try {
        const gitAfter = captureGitSnapshot(config.repoRoot);
        record.validation = runQualityGate({
          repoRoot: config.repoRoot,
          checks: [],
          gitBefore,
          gitAfter,
          allowedScope: mission.scope,
          forbiddenPathPatterns: config.forbiddenPathPatterns.map((p) => new RegExp(p, 'i')),
        });
        record.gitDiff = record.validation.gitDiff;
        record.filesChanged = record.gitDiff?.missionChanges ?? [];
      } catch {
        // ignore git snapshot errors after mission failure
      }
    }

    record.finishedAt = nowIso();
    const progress = record.status === 'accepted';
    const report = buildMissionReport({
      mission,
      record,
      validation: record.validation,
      correctionAttempts: Math.max(0, attempt - 1),
      nextAction: progress
        ? 'Selecionar próxima missão elegível.'
        : attempt < maxAttempts
          ? 'Reavaliar falha e tentar novamente dentro do limite.'
          : 'Intervenção humana ou redefinição de missão necessária.',
    });
    try {
      record.reportPath = writeMissionReport(config.reportsDir, report);
    } catch (err) {
      log(config, 'report write failed', {
        missionId: mission.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    state = appendRun(state, record);
    log(config, 'mission end', {
      missionId: mission.id,
      attempt,
      status: record.status,
      exitCode: record.exitCode,
      reportPath: record.reportPath,
    });

    if (progress) {
      state = markMissionCompleted(state, mission.id);
      state = { ...state, sessionMissionCount: (state.sessionMissionCount ?? 0) + 1 };
      state = saveState(config.stateFile, {
        ...state,
        status: 'idle',
        currentMissionId: undefined,
        currentAttempt: undefined,
        lastStopReason: undefined,
      });
      lastResult = { record, progress: true, shouldStop: false, stopReason: undefined };
      break;
    }

    state = markMissionFailed(state, mission.id, record.error ?? 'failed');
    const blockedByAttempts = attempt >= maxAttempts;
    const blockedByFailures = state.consecutiveFailures >= config.maxConsecutiveFailures;
    const blockedByNoProgress = state.consecutiveNoProgress >= config.maxConsecutiveNoProgress;
    if (blockedByAttempts) {
      state = {
        ...state,
        blockedMissionIds: state.blockedMissionIds.includes(mission.id)
          ? state.blockedMissionIds
          : [...state.blockedMissionIds, mission.id],
      };
    }
    const shouldStop =
      blockedByAttempts || blockedByFailures || blockedByNoProgress || config.autoPauseOnFailure;
    state = { ...state, sessionMissionCount: (state.sessionMissionCount ?? 0) + 1 };
    state = saveState(config.stateFile, {
      ...state,
      status: shouldStop ? 'blocked' : 'idle',
      currentMissionId: undefined,
      currentAttempt: undefined,
      lastStopReason: blockedByFailures
        ? 'failure-limit'
        : blockedByNoProgress
          ? 'no-progress-limit'
          : config.autoPauseOnFailure
            ? 'auto-pause-on-failure'
            : blockedByAttempts
              ? 'attempt-limit'
              : undefined,
    });
    lastResult = { record, progress: false, shouldStop, stopReason: state.lastStopReason };
    if (shouldStop) break;
    attempt += 1;
  }

  if (!lastResult) {
    state = markMissionBlocked(state, mission.id, `Limite de tentativas excedido (${maxAttempts})`);
    state = saveState(config.stateFile, {
      ...state,
      status: 'blocked',
      lastStopReason: 'attempt-limit',
      currentMissionId: undefined,
      currentAttempt: undefined,
    });
    return { state, message: `Missão ${mission.id} excedeu tentativas` };
  }

  if (config.missionIntervalMs > 0 && !lastResult.shouldStop) {
    await new Promise((r) => setTimeout(r, config.missionIntervalMs));
  }

  return {
    state,
    result: lastResult,
    message: lastResult.progress ? `Missão aceita: ${mission.id}` : `Missão falhou: ${mission.id}`,
  };
}

export function pauseOrchestrator(config: OrchestratorConfig): OrchestratorState {
  const state = ensureState(config);
  return saveState(config.stateFile, { ...state, status: 'paused', lastStopReason: 'paused' });
}

export function stopOrchestrator(config: OrchestratorConfig): OrchestratorState {
  const state = ensureState(config);
  return saveState(config.stateFile, {
    ...state,
    status: 'stopped',
    lastStopReason: 'stopped',
    currentMissionId: undefined,
    currentAttempt: undefined,
  });
}

export function resumeOrchestrator(config: OrchestratorConfig): OrchestratorState {
  const state = ensureState(config);
  if (
    state.status === 'paused' ||
    state.status === 'stopped' ||
    state.status === 'blocked' ||
    state.status === 'completed'
  ) {
    return saveState(config.stateFile, {
      ...state,
      status: 'idle',
      lastError: undefined,
      lastStopReason: undefined,
      sessionStartedAt: undefined,
      sessionDeadlineAt: undefined,
      sessionMissionCount: 0,
      consecutiveNoProgress: 0,
      consecutiveFailures: 0,
    });
  }
  return state;
}

export function recoverState(config: OrchestratorConfig): OrchestratorState {
  const state = ensureState(config);
  if (state.status !== 'running') return state;

  const currentMissionId = state.currentMissionId;
  const runs = [...state.runs];
  const last = runs[runs.length - 1];
  if (last && last.status === 'running') {
    runs[runs.length - 1] = {
      ...last,
      status: 'interrupted',
      finishedAt: nowIso(),
      error:
        last.error ??
        'Processo interrompido durante execução. Resultado desconhecido; revalidação manual necessária antes de reenviar.',
    };
  }

  const interruptedMissionIds =
    currentMissionId && !state.interruptedMissionIds.includes(currentMissionId)
      ? [...state.interruptedMissionIds, currentMissionId]
      : state.interruptedMissionIds;

  const next: OrchestratorState = {
    ...state,
    runs,
    status: 'idle',
    currentMissionId: undefined,
    currentAttempt: undefined,
    interruptedMissionIds,
    consecutiveNoProgress: state.consecutiveNoProgress + 1,
    lastStopReason: 'recovered-interruption',
    lastError:
      'Recuperado após interrupção. Missão anterior marcada como interrompida; não reenviar automaticamente sem revalidação.',
  };
  return saveState(config.stateFile, next);
}

export function resolveInterruptedMission(
  config: OrchestratorConfig,
  input: {
    missionId: string;
    decision: InterruptedDecision;
    decidedBy?: string;
    notes: string;
    reportPath?: string;
    gitSnapshotPath?: string;
    checksPerformed?: string[];
    evidence?: string[];
  },
): OrchestratorState {
  const state = ensureState(config);
  const missionId = input.missionId.trim();
  if (!missionId) throw new Error('missionId obrigatório');
  if (!state.interruptedMissionIds.includes(missionId)) {
    throw new Error(`Missão ${missionId} não está marcada como interrompida`);
  }
  const notes = input.notes?.trim() ?? '';
  if (!notes) throw new Error('notes obrigatório para decisão explícita de missão interrompida');
  const checksPerformed = (input.checksPerformed ?? []).map((s) => s.trim()).filter(Boolean);
  const evidence = (input.evidence ?? []).map((s) => s.trim()).filter(Boolean);
  if (input.decision !== 'abandon' && checksPerformed.length === 0 && evidence.length === 0) {
    throw new Error(
      'Revalidação/retomada exige checksPerformed ou evidence explícitos (relatório, snapshot, testes, critérios).',
    );
  }

  const resolution: InterruptedMissionResolution = {
    missionId,
    decision: input.decision,
    decidedAt: nowIso(),
    decidedBy: input.decidedBy?.trim() || 'operator',
    notes,
    reportPath: input.reportPath?.trim() || undefined,
    gitSnapshotPath: input.gitSnapshotPath?.trim() || undefined,
    checksPerformed,
    evidence,
  };

  let interruptedMissionIds = [...state.interruptedMissionIds];
  let blockedMissionIds = [...state.blockedMissionIds];
  const failedMissionIds = [...state.failedMissionIds];
  let status = state.status;
  let lastError = state.lastError;
  let lastStopReason = state.lastStopReason;

  if (input.decision === 'resume') {
    const prior = state.interruptedResolutions[missionId];
    const revalidated =
      prior?.decision === 'revalidate' || checksPerformed.length > 0 || evidence.length > 0;
    if (!revalidated) {
      throw new Error(
        'Retomada segura não comprovada: registre revalidação/evidências antes de retomar missão interrompida.',
      );
    }
    interruptedMissionIds = interruptedMissionIds.filter((id) => id !== missionId);
    blockedMissionIds = blockedMissionIds.filter((id) => id !== missionId);
    // keep failedMissionIds as-is; mission was interrupted, not necessarily failed
    if (status === 'blocked' && lastStopReason === 'recovered-interruption') {
      status = 'idle';
      lastError = undefined;
      lastStopReason = undefined;
    }
  } else if (input.decision === 'abandon') {
    interruptedMissionIds = interruptedMissionIds.filter((id) => id !== missionId);
    if (!blockedMissionIds.includes(missionId))
      blockedMissionIds = [...blockedMissionIds, missionId];
    lastError = `Missão interrompida abandonada por decisão explícita: ${missionId}`;
  } else {
    // revalidate: keep interrupted, do not auto-requeue
    lastError = `Missão interrompida aguarda decisão final após revalidação: ${missionId}`;
  }

  const next: OrchestratorState = {
    ...state,
    status,
    interruptedMissionIds,
    blockedMissionIds,
    failedMissionIds,
    interruptedResolutions: {
      ...state.interruptedResolutions,
      [missionId]: resolution,
    },
    lastError,
    lastStopReason,
  };
  const saved = saveState(config.stateFile, next);
  log(config, 'interrupted mission resolved', resolution);
  return saved;
}

export function getMissionReport(config: OrchestratorConfig, missionId: string, attempt?: number) {
  if (!existsSync(config.reportsDir)) return null;
  const files = readdirSync(config.reportsDir)
    .filter((f) => f.includes(`-${missionId}-attempt-`) && f.endsWith('.json'))
    .sort();
  const filtered =
    attempt !== undefined ? files.filter((f) => f.endsWith(`-attempt-${attempt}.json`)) : files;
  const file = filtered[filtered.length - 1];
  if (!file) return null;
  const full = resolve(config.reportsDir, file);
  return JSON.parse(readFileSync(full, 'utf8')) as unknown;
}

export function getHistory(config: OrchestratorConfig, limit = 20) {
  const state = ensureState(config);
  return {
    runs: state.runs.slice(-limit).map((r) => ({
      missionId: r.missionId,
      attempt: r.attempt,
      status: r.status,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      exitCode: r.exitCode,
      sessionId: r.sessionId,
      model: r.model,
      reportPath: r.reportPath,
      cost: r.cost,
      error: r.error,
      filesChanged: r.gitDiff?.missionChanges ?? r.filesChanged ?? [],
    })),
  };
}

export function getStatus(config: OrchestratorConfig) {
  const state = ensureState(config);
  const missions = loadMissions(config.missionsFile);
  const next = selectNextMission(missions, state);
  const lastRun = state.runs[state.runs.length - 1];
  const lock = getLockStatus(config.lockFile);
  return {
    status: state.status,
    currentMissionId: state.currentMissionId,
    currentAttempt: state.currentAttempt,
    completed: state.totalMissionsCompleted,
    failed: state.totalMissionsFailed,
    blocked: state.blockedMissionIds.length,
    interrupted: state.interruptedMissionIds.length,
    interruptedMissionIds: state.interruptedMissionIds,
    interruptedResolutions: state.interruptedResolutions,
    consecutiveNoProgress: state.consecutiveNoProgress,
    consecutiveFailures: state.consecutiveFailures,
    sessionMissionCount: state.sessionMissionCount,
    sessionStartedAt: state.sessionStartedAt,
    sessionDeadlineAt: state.sessionDeadlineAt,
    lastStopReason: state.lastStopReason,
    lastError: state.lastError,
    nextMissionId: next?.id ?? null,
    nextMissionTitle: next?.title ?? null,
    lastRun: lastRun
      ? {
          missionId: lastRun.missionId,
          status: lastRun.status,
          finishedAt: lastRun.finishedAt,
          exitCode: lastRun.exitCode,
          reportPath: lastRun.reportPath,
          cost: lastRun.cost,
        }
      : null,
    lock: {
      exists: lock.exists,
      pidAlive: lock.pidAlive,
      orphaned: lock.orphaned,
      invalid: lock.invalid,
      error: lock.error,
      info: lock.lock,
    },
    stateFile: config.stateFile,
    missionsFile: config.missionsFile,
    lockFile: config.lockFile,
    reportsDir: config.reportsDir,
  };
}
