import { spawnSync } from 'node:child_process';
import type { GitMissionDiff, GitSnapshot, GitSnapshotFile } from './types.ts';

export function captureGitSnapshot(repoRoot: string): GitSnapshot {
  const res = spawnSync('git', ['status', '--porcelain=v1'], {
    cwd: repoRoot,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 5 * 1024 * 1024,
  });
  if (res.status !== 0) throw new Error(res.stderr || 'git status --porcelain failed');
  const status = res.stdout ?? '';
  const files = parsePorcelain(status);
  return { capturedAt: new Date().toISOString(), status, files };
}

export function parsePorcelain(porcelain: string): GitSnapshotFile[] {
  return porcelain
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => {
      const status = line.slice(0, 2);
      let path = line.slice(3);
      // rename format: "R  old -> new"
      const arrow = path.indexOf(' -> ');
      if (arrow !== -1) path = path.slice(arrow + 4);
      return { status, path: path.trim() };
    })
    .filter((f) => f.path.length > 0);
}

function statusCategory(status: string): 'added' | 'modified' | 'removed' | 'other' {
  const x = status[0] ?? ' ';
  const y = status[1] ?? ' ';
  const chars = `${x}${y}`;
  if (chars.includes('?') || chars.includes('A')) return 'added';
  if (chars.includes('D')) return 'removed';
  if (chars.includes('M') || chars.includes('R') || chars.includes('C') || chars.includes('U'))
    return 'modified';
  return 'other';
}

export function diffGitSnapshots(before: GitSnapshot, after: GitSnapshot): GitMissionDiff {
  const beforeMap = new Map(before.files.map((f) => [f.path, f.status]));
  const afterMap = new Map(after.files.map((f) => [f.path, f.status]));
  const allPaths = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const preExisting: string[] = [];
  const missionChanges: string[] = [];
  const unexpectedChanges: string[] = [];
  const added: string[] = [];
  const modified: string[] = [];
  const removed: string[] = [];

  for (const path of [...allPaths].sort()) {
    const b = beforeMap.get(path);
    const a = afterMap.get(path);
    if (b === a) {
      if (b !== undefined) preExisting.push(path);
      continue;
    }
    // Changed during mission: either new, removed from status, or status changed
    missionChanges.push(path);
    if (a === undefined) {
      // disappeared from status - could be committed or removed; treat as removed from dirty set
      removed.push(path);
    } else {
      const cat = statusCategory(a);
      if (cat === 'added') added.push(path);
      else if (cat === 'removed') removed.push(path);
      else modified.push(path);
    }
  }

  // Unexpected changes: anything that changed but was not in the before set as "pre-existing"?
  // We define unexpected as changes not attributable to mission scope being unknown;
  // the orchestrator will classify further. Here, all diffs are missionChanges.
  // unexpectedChanges is left for orchestrator to populate based on allowed scope.

  return {
    before,
    after,
    preExisting,
    missionChanges,
    unexpectedChanges,
    added,
    modified,
    removed,
  };
}

export function formatGitSnapshot(snapshot: GitSnapshot): string {
  return snapshot.status;
}
