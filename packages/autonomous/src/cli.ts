#!/usr/bin/env node
import { resolve } from 'node:path';
import {
  acquireOrchestratorLock,
  defaultConfig,
  ensureState,
  getHistory,
  getLockInfo,
  getMissionReport,
  getStatus,
  pauseOrchestrator,
  recoverOrchestratorLock,
  recoverState,
  releaseOrchestratorLock,
  resolveInterruptedMission,
  resumeOrchestrator,
  runNextMission,
  stopOrchestrator,
} from './orchestrator.ts';
import { loadMissions, selectNextMission } from './planner.ts';
import type { LockInfo, OrchestratorConfig } from './types.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

function has(name: string): boolean {
  return process.argv.includes(name);
}

function argsAll(name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < process.argv.length; i += 1) {
    const value = process.argv[i + 1];
    if (process.argv[i] === name && typeof value === 'string') {
      values.push(value);
    }
  }
  return values;
}

function buildConfig(): OrchestratorConfig {
  const repoRoot = resolve(arg('--repo') ?? process.cwd());
  const config = defaultConfig(repoRoot);
  if (arg('--state')) config.stateFile = resolve(repoRoot, arg('--state')!);
  if (arg('--missions')) config.missionsFile = resolve(repoRoot, arg('--missions')!);
  if (arg('--log')) config.logFile = resolve(repoRoot, arg('--log')!);
  if (arg('--lock')) config.lockFile = resolve(repoRoot, arg('--lock')!);
  if (arg('--reports')) config.reportsDir = resolve(repoRoot, arg('--reports')!);
  if (arg('--max-missions')) config.maxMissionsPerSession = Number(arg('--max-missions'));
  if (arg('--max-minutes')) config.maxSessionRuntimeMs = Number(arg('--max-minutes')) * 60_000;
  if (arg('--max-mission-minutes'))
    config.maxMissionRuntimeMs = Number(arg('--max-mission-minutes')) * 60_000;
  if (arg('--max-attempts')) config.maxAttemptsPerMission = Number(arg('--max-attempts'));
  if (arg('--max-no-progress')) config.maxConsecutiveNoProgress = Number(arg('--max-no-progress'));
  if (arg('--max-failures')) config.maxConsecutiveFailures = Number(arg('--max-failures'));
  if (arg('--mission-interval-ms')) config.missionIntervalMs = Number(arg('--mission-interval-ms'));
  if (has('--auto-pause-on-failure')) config.autoPauseOnFailure = true;
  if (has('--dry-run')) config.dryRun = true;
  return config;
}

function print(obj: unknown): void {
  console.log(JSON.stringify(obj, null, 2));
}

function formatCost(cost: unknown): string {
  if (!cost || typeof cost !== 'object') return 'não informado';
  const c = cost as Record<string, unknown>;
  if (c.measured === true && typeof c.total === 'number')
    return `${c.total} ${c.currency ?? 'USD'}`;
  if (typeof c.inputTokens === 'number' || typeof c.outputTokens === 'number')
    return `tokens in=${String(c.inputTokens ?? '?')} out=${String(c.outputTokens ?? '?')} (custo monetário não informado)`;
  return typeof c.note === 'string' ? c.note : 'não informado';
}

async function main() {
  const cmd = process.argv[2] ?? 'help';
  const config = buildConfig();

  if (cmd === 'help' || has('--help')) {
    console.log(`personal-os-autonomous
Comandos:
  status                 Estado, lock, próximo, limites, motivo de bloqueio
  queue                  Fila e elegibilidade
  history [--limit 20]   Histórico resumido com custo/relatório
  report --mission ID [--attempt N]  Relatório individual
  lock                   Estado do lock
  recover-lock [--force] Recuperação explícita de lock órfão/inválido
  recover                Recupera estado interrompido (não reenfileira automaticamente)
  resolve-interrupted --mission ID --decision revalidate|resume|abandon --notes "..." [--evidence ...] [--check ...] [--report-path ...] [--snapshot-path ...]
                         Registra decisão explícita para missão interrompida. Não reexecuta automaticamente.
  run-next               Executa próxima missão (com lock)
  start                  Sessão com limites
  pause|resume|stop

Flags comuns:
  --repo . --state .autonomous/state.json --missions docs/autonomous/missions.json
  --log .autonomous/orchestrator.log --lock .autonomous/orchestrator.lock --reports .autonomous/reports
  --max-missions 5 --max-minutes 30 --max-mission-minutes 10 --max-attempts 2
  --max-no-progress 3 --max-failures 3 --mission-interval-ms 0 --auto-pause-on-failure
`);
    return;
  }

  if (cmd === 'status') return print(getStatus(config));
  if (cmd === 'lock') return print(getLockInfo(config));
  if (cmd === 'pause') return print({ status: pauseOrchestrator(config).status });
  if (cmd === 'stop') return print({ status: stopOrchestrator(config).status });
  if (cmd === 'resume') return print({ status: resumeOrchestrator(config).status });

  if (cmd === 'recover') {
    const state = recoverState(config);
    return print({
      status: state.status,
      lastError: state.lastError,
      lastStopReason: state.lastStopReason,
      interruptedMissionIds: state.interruptedMissionIds,
      note: 'Missões interrompidas não são reenviadas automaticamente; revalide antes de nova execução.',
    });
  }

  if (cmd === 'recover-lock') {
    const force = has('--force');
    const result = recoverOrchestratorLock(config, force);
    return print(result);
  }

  if (cmd === 'resolve-interrupted') {
    const missionId = arg('--mission');
    const decision = arg('--decision');
    const notes = arg('--notes');
    if (!missionId) throw new Error('Use --mission <ID>');
    if (decision !== 'revalidate' && decision !== 'resume' && decision !== 'abandon') {
      throw new Error('Use --decision revalidate|resume|abandon');
    }
    if (!notes) throw new Error('Use --notes "..." com evidência da inspeção/decisão');
    const state = resolveInterruptedMission(config, {
      missionId,
      decision,
      decidedBy: arg('--by') ?? process.env.USER ?? 'operator',
      notes,
      reportPath: arg('--report-path'),
      gitSnapshotPath: arg('--snapshot-path'),
      checksPerformed: argsAll('--check'),
      evidence: argsAll('--evidence'),
    });
    return print({
      status: state.status,
      missionId,
      decision,
      interruptedMissionIds: state.interruptedMissionIds,
      resolution: state.interruptedResolutions[missionId],
      note: 'Missões interrompidas não são reenviadas automaticamente; retomada só após decisão explícita.',
    });
  }

  if (cmd === 'queue') {
    const state = ensureState(config);
    const missions = loadMissions(config.missionsFile);
    const next = selectNextMission(missions, state);
    return print({
      next: next ? { id: next.id, title: next.title, priority: next.priority } : null,
      missions: missions.map((m) => ({
        id: m.id,
        title: m.title,
        priority: m.priority,
        dependencies: m.dependencies,
        completed: state.completedMissionIds.includes(m.id),
        failed: state.failedMissionIds.includes(m.id),
        blocked: state.blockedMissionIds.includes(m.id),
        interrupted: state.interruptedMissionIds.includes(m.id),
      })),
    });
  }

  if (cmd === 'history') {
    const limit = Number(arg('--limit') ?? 20);
    const history = getHistory(config, limit);
    return print({
      runs: history.runs.map((r) => ({ ...r, costDisplay: formatCost(r.cost) })),
    });
  }

  if (cmd === 'report') {
    const missionId = arg('--mission');
    if (!missionId) throw new Error('Use --mission <ID>');
    const attemptArg = arg('--attempt');
    const attempt = attemptArg ? Number(attemptArg) : undefined;
    const report = getMissionReport(config, missionId, attempt);
    if (!report) throw new Error(`Relatório não encontrado para ${missionId}`);
    return print(report);
  }

  const withCliLock = async <T>(fn: (lock: LockInfo) => Promise<T>): Promise<T> => {
    const lock = acquireOrchestratorLock(config);
    let released = false;
    const onSignal = (signal: 'SIGINT' | 'SIGTERM') => {
      if (!released) {
        try {
          releaseOrchestratorLock(config, lock.sessionId);
          released = true;
        } catch {
          // best-effort release on signal
        }
      }
      process.exit(signal === 'SIGINT' ? 130 : 143);
    };
    const onSigint = () => onSignal('SIGINT');
    const onSigterm = () => onSignal('SIGTERM');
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
        } catch {
          // best-effort release
        }
        released = true;
      }
    }
  };

  if (cmd === 'run-next') {
    recoverState(config);
    return await withCliLock(async (lock) => {
      const res = await runNextMission(config, { lock });
      return print({
        message: res.message,
        status: res.state.status,
        lastStopReason: res.state.lastStopReason,
        lastError: res.state.lastError,
        result: res.result
          ? {
              ...res.result.record,
              costDisplay: formatCost(res.result.record.cost),
            }
          : null,
      });
    });
  }

  if (cmd === 'start') {
    recoverState(config);
    return await withCliLock(async (lock) => {
      const start = Date.now();
      let executed = 0;
      let lastMessage = '';
      while (executed < config.maxMissionsPerSession) {
        const state = ensureState(config);
        if (state.status === 'paused' || state.status === 'stopped' || state.status === 'blocked')
          break;
        if (Date.now() - start > config.maxSessionRuntimeMs) {
          lastMessage = 'session-time-limit';
          break;
        }
        const res = await runNextMission(config, { lock });
        lastMessage = res.message;
        if (!res.result) break;
        executed += 1;
        if (res.result.shouldStop) break;
        if (
          res.state.status === 'paused' ||
          res.state.status === 'stopped' ||
          res.state.status === 'blocked'
        )
          break;
      }
      return print({ message: lastMessage, executed, status: getStatus(config) });
    });
  }

  throw new Error(`Comando desconhecido: ${cmd}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
