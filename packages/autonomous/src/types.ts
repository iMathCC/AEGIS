export type MissionStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'accepted'
  | 'failed'
  | 'blocked'
  | 'skipped'
  | 'interrupted';

export type OrchestratorStatus =
  'idle' | 'running' | 'paused' | 'stopped' | 'blocked' | 'completed';

export interface MissionDefinition {
  id: string;
  title: string;
  objective: string;
  justification: string;
  priority: number;
  dependencies: string[];
  scope: string[];
  acceptanceCriteria: string[];
  safetyLimits: string[];
  validation: string[];
  /** Optional shell command to run via opencode or directly as a validation-only mission. */
  prompt?: string;
  /** If true, mission is executed as a local command instead of opencode prompt. */
  localCommand?: string;
  maxAttempts: number;
  timeoutMs: number;
}

export interface GitSnapshotFile {
  path: string;
  status: string;
}

export interface GitSnapshot {
  capturedAt: string;
  status: string;
  files: GitSnapshotFile[];
}

export interface GitMissionDiff {
  before: GitSnapshot;
  after: GitSnapshot;
  preExisting: string[];
  missionChanges: string[];
  unexpectedChanges: string[];
  added: string[];
  modified: string[];
  removed: string[];
}

export interface MissionRunRecord {
  missionId: string;
  attempt: number;
  startedAt: string;
  finishedAt?: string;
  status: MissionStatus;
  sessionId?: string;
  model?: string;
  exitCode?: number | null;
  summary?: string;
  error?: string;
  validation?: ValidationResult;
  filesChanged?: string[];
  reportPath?: string;
  cost?: OpenCodeCostInfo;
  gitDiff?: GitMissionDiff;
}

export interface ValidationResult {
  ok: boolean;
  checks: Array<{
    name: string;
    ok: boolean;
    detail?: string;
    command?: string;
    exitCode?: number | null;
  }>;
  forbiddenChanges: string[];
  gitStatusBefore?: string;
  gitStatusAfter?: string;
  gitDiff?: GitMissionDiff;
}

export interface OpenCodeCostInfo {
  measured: boolean;
  total?: number;
  inputTokens?: number;
  outputTokens?: number;
  currency?: string;
  source?: string;
  note?: string;
}

export interface LockInfo {
  pid: number;
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  state: 'active' | 'releasing' | 'interrupted';
  repoRoot: string;
  hostname?: string;
}

export type InterruptedDecision = 'revalidate' | 'resume' | 'abandon';

export interface InterruptedMissionResolution {
  missionId: string;
  decision: InterruptedDecision;
  decidedAt: string;
  decidedBy: string;
  notes: string;
  reportPath?: string;
  gitSnapshotPath?: string;
  checksPerformed: string[];
  evidence: string[];
}

export interface OrchestratorState {
  version: 1;
  status: OrchestratorStatus;
  createdAt: string;
  updatedAt: string;
  sessionStartedAt?: string;
  sessionDeadlineAt?: string;
  sessionMissionCount: number;
  currentMissionId?: string;
  currentAttempt?: number;
  completedMissionIds: string[];
  failedMissionIds: string[];
  blockedMissionIds: string[];
  interruptedMissionIds: string[];
  interruptedResolutions: Record<string, InterruptedMissionResolution>;
  runs: MissionRunRecord[];
  lastCheckpointAt?: string;
  lastError?: string;
  lastStopReason?: string;
  consecutiveNoProgress: number;
  consecutiveFailures: number;
  totalMissionsCompleted: number;
  totalMissionsFailed: number;
  lastLockSessionId?: string;
}

export interface OrchestratorConfig {
  repoRoot: string;
  stateFile: string;
  missionsFile: string;
  logFile: string;
  lockFile: string;
  reportsDir: string;
  maxAttemptsPerMission: number;
  maxMissionRuntimeMs: number;
  maxSessionRuntimeMs: number;
  maxConsecutiveNoProgress: number;
  maxConsecutiveFailures: number;
  maxMissionsPerSession: number;
  missionIntervalMs: number;
  autoPauseOnFailure: boolean;
  dryRun: boolean;
  allowedWriteRoots: string[];
  forbiddenPathPatterns: string[];
  forbiddenCommandPatterns: string[];
}

export interface RunMissionResult {
  record: MissionRunRecord;
  progress: boolean;
  shouldStop: boolean;
  stopReason?: string;
}

export interface MissionReport {
  missionId: string;
  title: string;
  objective: string;
  justification: string;
  model?: string;
  sessionId?: string;
  attempt: number;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  status: MissionStatus;
  exitCode?: number | null;
  filesChanged: string[];
  gitDiff?: GitMissionDiff;
  checks: ValidationResult['checks'];
  acceptanceCriteria: string[];
  evidence: string[];
  errors: string[];
  correctionAttempts: number;
  qualityGate: 'accepted' | 'failed' | 'blocked' | 'interrupted';
  nextAction: string;
  cost?: OpenCodeCostInfo;
  safetyViolations: string[];
}
