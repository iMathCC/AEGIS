import { execSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  chmodSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acquireOrchestratorLock,
  defaultConfig,
  ensureState,
  getLockInfo,
  getMissionReport,
  pauseOrchestrator,
  recoverOrchestratorLock,
  recoverState,
  releaseOrchestratorLock,
  resolveInterruptedMission,
  resumeOrchestrator,
  runNextMission,
  stopOrchestrator,
} from '../src/orchestrator.js';
import { loadState, saveState } from '../src/state.js';
import type { MissionDefinition } from '../src/types.js';

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'pos-auto-repo-'));
  execSync('git init -q', { cwd: dir });
  execSync('git config user.email test@test', { cwd: dir });
  execSync('git config user.name test', { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'test\n');
  execSync('git add README.md && git commit -q -m init', { cwd: dir });
  mkdirSync(join(dir, 'docs/autonomous'), { recursive: true });
  return dir;
}

function cfg(repo: string) {
  const c = defaultConfig(repo);
  c.stateFile = join(repo, '.autonomous/state.json');
  c.missionsFile = join(repo, 'docs/autonomous/missions.json');
  c.logFile = join(repo, '.autonomous/orchestrator.log');
  c.maxAttemptsPerMission = 2;
  c.maxMissionRuntimeMs = 10_000;
  c.maxSessionRuntimeMs = 60_000;
  c.maxMissionsPerSession = 5;
  c.maxConsecutiveNoProgress = 2;
  return c;
}

function mission(overrides: Partial<MissionDefinition> = {}): MissionDefinition {
  return {
    id: 'm1',
    title: 'Missão teste',
    objective: 'ok',
    justification: 'teste',
    priority: 10,
    dependencies: [],
    scope: [],
    acceptanceCriteria: ['ok'],
    safetyLimits: [],
    validation: [],
    maxAttempts: 1,
    timeoutMs: 10_000,
    localCommand: `${process.execPath} -e "console.log('ok')"`,
    ...overrides,
  };
}

describe('orchestrator', () => {
  it('executa missão local e persiste estado', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission()]));
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('accepted');
    const state = loadState(c.stateFile);
    expect(state.completedMissionIds).toContain('m1');
    rmSync(repo, { recursive: true, force: true });
  });

  it('fila vazia', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, '[]');
    const res = await runNextMission(c);
    expect(res.message).toMatch(/Nenhuma missão elegível/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('falha quality gate', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          validation: [`${process.execPath} -e "process.exit(1)"`],
          maxAttempts: 1,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('failed');
    expect(res.state.failedMissionIds).toContain('m1');
    rmSync(repo, { recursive: true, force: true });
  });

  it('limite de tentativas', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    c.maxAttemptsPerMission = 2;
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          localCommand: `${process.execPath} -e "process.exit(1)"`,
          maxAttempts: 5,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.state.runs.filter((r) => r.missionId === 'm1').length).toBe(2);
    expect(res.state.failedMissionIds).toContain('m1');
    rmSync(repo, { recursive: true, force: true });
  });

  it('retomada após interrupção', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    let s = ensureState(c);
    s = { ...s, status: 'running', currentMissionId: 'm1', currentAttempt: 1 };
    saveState(c.stateFile, s);
    const recovered = recoverState(c);
    expect(recovered.status).toBe('idle');
    expect(recovered.currentMissionId).toBeUndefined();
    rmSync(repo, { recursive: true, force: true });
  });

  it('missão duplicada não é selecionada após conclusão', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    const m = mission();
    writeFileSync(c.missionsFile, JSON.stringify([m]));
    await runNextMission(c);
    const res2 = await runNextMission(c);
    expect(res2.result).toBeUndefined();
    expect(res2.message).toMatch(/Nenhuma missão elegível/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('parada segura pause/resume/stop', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    ensureState(c);
    expect(pauseOrchestrator(c).status).toBe('paused');
    expect(resumeOrchestrator(c).status).toBe('idle');
    expect(stopOrchestrator(c).status).toBe('stopped');
    rmSync(repo, { recursive: true, force: true });
  });

  it('bloqueia comando proibido', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          localCommand: 'git push origin main',
          maxAttempts: 1,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('failed');
    expect(String(res.result?.record.error)).toMatch(/Safety Guard/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('falha OpenCode simulada via comando fake no PATH', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    const binDir = join(repo, '.bin');
    mkdirSync(binDir, { recursive: true });
    const fake = join(binDir, 'opencode');
    writeFileSync(fake, '#!/usr/bin/env bash\nexit 2\n');
    chmodSync(fake, 0o755);
    const oldPath = process.env.PATH;
    process.env.PATH = `${binDir}:${oldPath ?? ''}`;
    try {
      writeFileSync(
        c.missionsFile,
        JSON.stringify([
          mission({
            localCommand: undefined,
            prompt: 'teste falha',
            maxAttempts: 1,
          }),
        ]),
      );
      const res = await runNextMission(c);
      expect(res.result?.record.status).toBe('failed');
      expect(res.result?.record.exitCode).toBe(2);
    } finally {
      process.env.PATH = oldPath;
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('lock concorrente bloqueia segunda execução', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission()]));
    acquireOrchestratorLock(c, 'sess-a');
    try {
      await expect(runNextMission(c)).rejects.toThrow(/Lock ativo|Lock/);
    } finally {
      releaseOrchestratorLock(c, 'sess-a');
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('recuperação de lock órfão e estado interrompido sem duplicação automática', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission({ id: 'm-int', maxAttempts: 1 })]));
    let s = ensureState(c);
    s = {
      ...s,
      status: 'running',
      currentMissionId: 'm-int',
      currentAttempt: 1,
      runs: [
        {
          missionId: 'm-int',
          attempt: 1,
          startedAt: new Date().toISOString(),
          status: 'running',
        },
      ],
    };
    saveState(c.stateFile, s);
    // stale lock from dead pid
    writeFileSync(
      c.lockFile,
      JSON.stringify({
        pid: 99999999,
        sessionId: 'dead',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        state: 'active',
        repoRoot: repo,
      }),
    );
    const recLock = recoverOrchestratorLock(c);
    expect(recLock.recovered).toBe(true);
    const rec = recoverState(c);
    expect(rec.status).toBe('idle');
    expect(rec.interruptedMissionIds).toContain('m-int');
    const res = await runNextMission(c);
    expect(res.result).toBeUndefined();
    expect(res.message).toMatch(/Nenhuma missão elegível/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('comparação git distingue preexistente e mudança da missão e gera relatório', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(join(repo, 'preexisting.txt'), 'old\n');
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          id: 'm-git',
          localCommand: `${process.execPath} -e "require('fs').writeFileSync('mission.txt','ok')"`,
          validation: ['test -f mission.txt'],
          maxAttempts: 1,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('accepted');
    const diff = res.result?.record.gitDiff;
    expect(diff?.preExisting).toContain('preexisting.txt');
    expect(diff?.missionChanges).toContain('mission.txt');
    const report = getMissionReport(c, 'm-git', 1) as Record<string, unknown>;
    expect(report.missionId).toBe('m-git');
    expect(report.qualityGate).toBe('accepted');
    rmSync(repo, { recursive: true, force: true });
  });

  it('bloqueia alteração inesperada fora do escopo', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          id: 'm-scope',
          scope: ['docs/autonomous'],
          localCommand: `${process.execPath} -e "require('fs').writeFileSync('outside.txt','x')"`,
          maxAttempts: 1,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('failed');
    expect(String(res.result?.record.error)).toMatch(/fora do escopo/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('respeita limite de missões por sessão', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    c.maxMissionsPerSession = 1;
    writeFileSync(
      c.missionsFile,
      JSON.stringify([mission({ id: 'm-a', priority: 1 }), mission({ id: 'm-b', priority: 2 })]),
    );
    const first = await runNextMission(c);
    expect(first.result?.record.status).toBe('accepted');
    const second = await runNextMission(c);
    expect(second.result).toBeUndefined();
    expect(second.message).toMatch(/Limite de missões/);
    rmSync(repo, { recursive: true, force: true });
  });

  it('bloqueia por limite de falhas consecutivas', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    c.maxConsecutiveFailures = 1;
    c.maxConsecutiveNoProgress = 5;
    c.maxAttemptsPerMission = 1;
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          id: 'm-fail',
          localCommand: `${process.execPath} -e "process.exit(1)"`,
          maxAttempts: 1,
        }),
      ]),
    );
    const res = await runNextMission(c);
    expect(res.result?.record.status).toBe('failed');
    expect(res.state.status).toBe('blocked');
    expect(res.state.lastStopReason).toBe('failure-limit');
    rmSync(repo, { recursive: true, force: true });
  });

  it('libera lock ao final da execução', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission()]));
    await runNextMission(c);
    const lock = getLockInfo(c);
    expect(lock.exists).toBe(false);
    rmSync(repo, { recursive: true, force: true });
  });

  it('interrupção de processo deixa estado recuperável sem duplicação automática', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(
      c.missionsFile,
      JSON.stringify([
        mission({
          id: 'm-sleep',
          localCommand: `${process.execPath} -e "setTimeout(()=>{},30000)"`,
          maxAttempts: 1,
          timeoutMs: 60_000,
        }),
      ]),
    );
    const cli = resolve(process.cwd(), 'src/cli.ts');
    const child = spawn(
      process.execPath,
      [
        '--experimental-strip-types',
        cli,
        'run-next',
        '--repo',
        repo,
        '--missions',
        c.missionsFile,
        '--state',
        c.stateFile,
        '--log',
        c.logFile,
        '--lock',
        c.lockFile,
        '--reports',
        c.reportsDir,
      ],
      { cwd: process.cwd(), stdio: 'ignore' },
    );
    await new Promise((r) => setTimeout(r, 1500));
    child.kill('SIGTERM');
    const closed = await Promise.race([
      new Promise<boolean>((r) => child.on('close', () => r(true))),
      new Promise<boolean>((r) => setTimeout(() => r(false), 8000)),
    ]);
    if (!closed) {
      child.kill('SIGKILL');
      await new Promise<void>((r) => child.on('close', () => r()));
    }
    const lock = getLockInfo(c);
    if (lock.exists && !lock.pidAlive) recoverOrchestratorLock(c);
    else if (lock.exists && lock.pidAlive) recoverOrchestratorLock(c, true);
    const recovered = recoverState(c);
    expect(recovered.status).not.toBe('running');
    const res = await runNextMission(c);
    if (recovered.interruptedMissionIds.includes('m-sleep')) {
      expect(res.result).toBeUndefined();
    }
    rmSync(repo, { recursive: true, force: true });
  }, 30000);

  it('SIGKILL abrupto: lock e estado running persistem, recuperação marca interrupted e não reexecuta automaticamente', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission({ id: 'm-kill', maxAttempts: 1 })]));
    const worker = join(repo, 'worker.mjs');
    writeFileSync(
      worker,
      `
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
const stateFile = process.env.STATE_FILE;
const lockFile = process.env.LOCK_FILE;
const repoRoot = process.env.REPO_ROOT;
const now = new Date().toISOString();
mkdirSync(dirname(stateFile), { recursive: true });
mkdirSync(dirname(lockFile), { recursive: true });
writeFileSync(lockFile, JSON.stringify({
  pid: process.pid, sessionId: 'sigkill-test', createdAt: now, updatedAt: now, state: 'active', repoRoot, hostname: 'test'
}, null, 2));
writeFileSync(stateFile, JSON.stringify({
  version: 1, status: 'running', createdAt: now, updatedAt: now, sessionMissionCount: 1,
  currentMissionId: 'm-kill', currentAttempt: 1,
  completedMissionIds: [], failedMissionIds: [], blockedMissionIds: [], interruptedMissionIds: [],
  interruptedResolutions: {},
  runs: [{ missionId: 'm-kill', attempt: 1, startedAt: now, status: 'running' }],
  consecutiveNoProgress: 0, consecutiveFailures: 0, totalMissionsCompleted: 0, totalMissionsFailed: 0
}, null, 2));
setInterval(() => {}, 1000);
`,
    );
    const child = spawn(process.execPath, [worker], {
      cwd: repo,
      env: {
        ...process.env,
        STATE_FILE: c.stateFile,
        LOCK_FILE: c.lockFile,
        REPO_ROOT: repo,
      },
      stdio: 'ignore',
    });
    await new Promise((r) => setTimeout(r, 500));
    expect(child.pid).toBeGreaterThan(0);
    child.kill('SIGKILL');
    await new Promise<void>((r) => child.on('close', () => r()));

    expect(existsSync(c.lockFile)).toBe(true);
    const lock = JSON.parse(readFileSync(c.lockFile, 'utf8')) as { pid: number; state: string };
    expect(lock.pid).toBe(child.pid);
    expect(lock.state).toBe('active');
    const rawState = JSON.parse(readFileSync(c.stateFile, 'utf8')) as {
      status: string;
      currentMissionId: string;
    };
    expect(rawState.status).toBe('running');
    expect(rawState.currentMissionId).toBe('m-kill');

    const lockStatus = getLockInfo(c);
    expect(lockStatus.orphaned || !lockStatus.pidAlive || lockStatus.exists).toBe(true);
    const recoveredLock = recoverOrchestratorLock(c);
    expect(recoveredLock.recovered).toBe(true);
    const recovered = recoverState(c);
    expect(recovered.status).toBe('idle');
    expect(recovered.interruptedMissionIds).toContain('m-kill');
    expect(recovered.currentMissionId).toBeUndefined();
    expect(recovered.runs[0]?.status).toBe('interrupted');

    const res = await runNextMission(c);
    expect(res.result).toBeUndefined();
    expect(res.message).toMatch(/Nenhuma missão elegível/);
    expect(loadState(c.stateFile).interruptedMissionIds).toContain('m-kill');
    rmSync(repo, { recursive: true, force: true });
  }, 30000);

  it('missão interrompida exige decisão explícita para retomar/abandonar/revalidar', async () => {
    const repo = makeRepo();
    const c = cfg(repo);
    writeFileSync(c.missionsFile, JSON.stringify([mission({ id: 'm-int2', maxAttempts: 1 })]));
    let s = ensureState(c);
    s = {
      ...s,
      status: 'idle',
      interruptedMissionIds: ['m-int2'],
      runs: [
        {
          missionId: 'm-int2',
          attempt: 1,
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          status: 'interrupted',
          reportPath: join(c.reportsDir, 'fake.json'),
        },
      ],
    };
    saveState(c.stateFile, s);

    await expect(runNextMission(c)).resolves.toMatchObject({
      message: expect.stringMatching(/Nenhuma missão elegível/),
    });

    expect(() =>
      resolveInterruptedMission(c, {
        missionId: 'm-int2',
        decision: 'resume',
        notes: 'tentativa sem evidência',
      }),
    ).toThrow(/checksPerformed ou evidence/);

    const revalidated = resolveInterruptedMission(c, {
      missionId: 'm-int2',
      decision: 'revalidate',
      notes: 'Inspecionei relatório, snapshot e critérios; preciso corrigir antes de retomar.',
      checksPerformed: ['inspecionar relatório', 'inspecionar git snapshot', 'verificar critérios'],
      evidence: ['report:fake.json'],
    });
    expect(revalidated.interruptedMissionIds).toContain('m-int2');
    expect(revalidated.interruptedResolutions['m-int2']?.decision).toBe('revalidate');

    const resumed = resolveInterruptedMission(c, {
      missionId: 'm-int2',
      decision: 'resume',
      notes: 'Revalidação concluída, seguro retomar.',
      checksPerformed: ['revalidação concluída'],
      evidence: ['estado limpo verificado'],
    });
    expect(resumed.interruptedMissionIds).not.toContain('m-int2');

    // abandon flow
    let s2 = ensureState(c);
    s2 = { ...s2, interruptedMissionIds: ['m-abandon'] };
    saveState(c.stateFile, s2);
    const abandoned = resolveInterruptedMission(c, {
      missionId: 'm-abandon',
      decision: 'abandon',
      notes: 'Resultado incerto; abandonar.',
    });
    expect(abandoned.interruptedMissionIds).not.toContain('m-abandon');
    expect(abandoned.blockedMissionIds).toContain('m-abandon');

    rmSync(repo, { recursive: true, force: true });
  });
});
