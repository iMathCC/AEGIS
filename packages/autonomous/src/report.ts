import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  MissionDefinition,
  MissionReport,
  MissionRunRecord,
  ValidationResult,
} from './types.ts';

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9]{16,}/g,
  /ghp_[A-Za-z0-9]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]{10,}/gi,
  /(?:password|passwd|secret|token|api[_-]?key|authorization)["']?\s*[:=]\s*["'][^"']{4,}["']/gi,
];

export function sanitizeText(text: string, max = 4000): string {
  let out = text ?? '';
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[REDACTED]');
  if (out.length > max) out = out.slice(0, max) + `\n...[truncated ${out.length - max} chars]`;
  return out;
}

export function buildMissionReport(params: {
  mission: MissionDefinition;
  record: MissionRunRecord;
  validation?: ValidationResult;
  correctionAttempts: number;
  nextAction: string;
}): MissionReport {
  const { mission, record, validation } = params;
  const filesChanged = record.gitDiff?.missionChanges ?? record.filesChanged ?? [];
  const errors = [record.error, ...(validation?.forbiddenChanges ?? [])]
    .filter((e): e is string => typeof e === 'string' && e.length > 0)
    .map((e) => sanitizeText(e, 1000));
  const evidence = [
    ...(validation?.checks ?? []).map(
      (c) =>
        `${c.name}: ${c.ok ? 'ok' : 'fail'}${c.exitCode !== undefined ? ` (exit ${c.exitCode})` : ''}`,
    ),
    `git.missionChanges=${filesChanged.length}`,
  ];
  return {
    missionId: mission.id,
    title: mission.title,
    objective: mission.objective,
    justification: mission.justification,
    model: record.model,
    sessionId: record.sessionId,
    attempt: record.attempt,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    durationMs:
      record.startedAt && record.finishedAt
        ? Date.parse(record.finishedAt) - Date.parse(record.startedAt)
        : undefined,
    status: record.status,
    exitCode: record.exitCode,
    filesChanged,
    gitDiff: record.gitDiff,
    checks: (validation?.checks ?? []).map((c) => ({
      ...c,
      detail: c.detail ? sanitizeText(c.detail, 2000) : c.detail,
    })),
    acceptanceCriteria: mission.acceptanceCriteria,
    evidence,
    errors,
    correctionAttempts: params.correctionAttempts,
    qualityGate:
      record.status === 'accepted'
        ? 'accepted'
        : record.status === 'blocked'
          ? 'blocked'
          : record.status === 'interrupted'
            ? 'interrupted'
            : 'failed',
    nextAction: params.nextAction,
    cost: record.cost,
    safetyViolations: validation?.forbiddenChanges ?? [],
  };
}

export function writeMissionReport(reportsDir: string, report: MissionReport): string {
  mkdirSync(reportsDir, { recursive: true });
  const ts = (report.finishedAt ?? report.startedAt).replace(/[:.]/g, '-');
  const file = join(reportsDir, `${ts}-${report.missionId}-attempt-${report.attempt}.json`);
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return file;
}
