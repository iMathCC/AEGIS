import { spawnSync } from 'node:child_process';
import { captureGitSnapshot, diffGitSnapshots } from './git-snapshot.ts';
import { checkChangedPaths } from './safety.ts';
import type { GitMissionDiff, GitSnapshot, ValidationResult } from './types.ts';

export interface CommandCheck {
  name: string;
  command: string;
  args: string[];
  cwd?: string;
  timeoutMs?: number;
  required?: boolean;
}

export interface CommandRunResult {
  name: string;
  command: string;
  ok: boolean;
  exitCode: number | null;
  detail: string;
  durationMs: number;
}

export function runCommandCheck(check: CommandCheck): CommandRunResult {
  const started = Date.now();
  const fullCommand = [check.command, ...check.args].join(' ').trim();
  const child = spawnSync(fullCommand, {
    cwd: check.cwd,
    encoding: 'utf8',
    timeout: check.timeoutMs ?? 120_000,
    maxBuffer: 10 * 1024 * 1024,
    env: process.env,
    shell: true,
  });
  const durationMs = Date.now() - started;
  const stdout = child.stdout ?? '';
  const stderr = child.stderr ?? '';
  const detail = [stdout, stderr].filter(Boolean).join('\n').slice(-4000);
  const ok = child.status === 0 && !child.error;
  const errorDetail = child.error ? `\nERROR: ${child.error.message}` : '';
  return {
    name: check.name,
    command: fullCommand,
    ok,
    exitCode: child.status,
    detail: (detail + errorDetail).slice(-4000),
    durationMs,
  };
}

export function getGitStatus(repoRoot: string): string {
  return captureGitSnapshot(repoRoot).status;
}

export function getChangedFiles(repoRoot: string): string[] {
  return captureGitSnapshot(repoRoot).files.map((f) => f.path);
}

export function classifyUnexpectedChanges(
  diff: GitMissionDiff,
  allowedScope: string[],
  _repoRoot: string,
): string[] {
  if (allowedScope.length === 0) return [];
  const normalizedScope = allowedScope.map((s) => s.replace(/\\/g, '/').replace(/^\.\//, ''));
  const unexpected: string[] = [];
  for (const path of diff.missionChanges) {
    const norm = path.replace(/\\/g, '/');
    const inScope = normalizedScope.some((scope) => {
      if (scope === '.' || scope === '*') return true;
      if (norm === scope) return true;
      if (norm.startsWith(scope.endsWith('/') ? scope : `${scope}/`)) return true;
      // allow absolute scope paths outside repo (e.g. /tmp/opencode/...) - these are not in git status
      return false;
    });
    if (!inScope) unexpected.push(path);
  }
  return unexpected;
}

export function runQualityGate(params: {
  repoRoot: string;
  checks: CommandCheck[];
  gitStatusBefore?: string;
  gitBefore?: GitSnapshot;
  gitAfter?: GitSnapshot;
  allowedScope?: string[];
  forbiddenPathPatterns?: RegExp[];
}): ValidationResult {
  const checkResults = params.checks.map((check) => runCommandCheck(check));
  const gitAfter = params.gitAfter ?? captureGitSnapshot(params.repoRoot);
  const gitBefore =
    params.gitBefore ??
    (params.gitStatusBefore !== undefined
      ? {
          capturedAt: '',
          status: params.gitStatusBefore,
          files: params.gitStatusBefore
            .split(/\r?\n/)
            .filter((l) => l.length > 0)
            .map((l) => {
              const status = l.slice(0, 2);
              let path = l.slice(3).trim();
              const arrow = path.indexOf(' -> ');
              if (arrow !== -1) path = path.slice(arrow + 4);
              return { status, path };
            }),
        }
      : gitAfter);
  const gitDiff = diffGitSnapshots(gitBefore, gitAfter);
  gitDiff.unexpectedChanges = classifyUnexpectedChanges(
    gitDiff,
    params.allowedScope ?? [],
    params.repoRoot,
  );

  const changed = gitDiff.missionChanges;
  const forbidden = checkChangedPaths(changed, params.forbiddenPathPatterns ?? []);
  const forbiddenChanges = forbidden.ok ? [] : [forbidden.reason ?? 'forbidden change'];
  const scopeViolations = gitDiff.unexpectedChanges.map(
    (p) => `Alteração fora do escopo declarado da missão: ${p}`,
  );
  const ok =
    checkResults.every((r) => r.ok) &&
    forbiddenChanges.length === 0 &&
    scopeViolations.length === 0;
  return {
    ok,
    checks: checkResults.map((r) => ({
      name: r.name,
      ok: r.ok,
      detail: r.detail,
      command: r.command,
      exitCode: r.exitCode,
    })),
    forbiddenChanges: [...forbiddenChanges, ...scopeViolations],
    gitStatusBefore: gitBefore.status,
    gitStatusAfter: gitAfter.status,
    gitDiff,
  };
}
