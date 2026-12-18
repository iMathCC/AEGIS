import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { captureGitSnapshot, diffGitSnapshots } from '../src/git-snapshot.js';
import { runQualityGate } from '../src/quality-gate.js';

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'pos-git-'));
  execSync('git init -q', { cwd: dir });
  execSync('git config user.email test@test', { cwd: dir });
  execSync('git config user.name test', { cwd: dir });
  writeFileSync(join(dir, 'README.md'), 'base\n');
  execSync('git add README.md && git commit -q -m init', { cwd: dir });
  return dir;
}

describe('git snapshot', () => {
  it('distingue alterações preexistentes, da missão e inesperadas', () => {
    const dir = repo();
    writeFileSync(join(dir, 'pre.txt'), 'pre\n'); // pre-existing dirty
    const before = captureGitSnapshot(dir);
    writeFileSync(join(dir, 'mission.txt'), 'ok\n'); // mission change
    const after = captureGitSnapshot(dir);
    const diff = diffGitSnapshots(before, after);
    expect(diff.preExisting).toContain('pre.txt');
    expect(diff.missionChanges).toContain('mission.txt');
    rmSync(dir, { recursive: true, force: true });
  });

  it('quality gate detecta alteração fora do escopo declarado', () => {
    const dir = repo();
    const before = captureGitSnapshot(dir);
    writeFileSync(join(dir, 'outside.txt'), 'x\n');
    const result = runQualityGate({
      repoRoot: dir,
      checks: [],
      gitBefore: before,
      allowedScope: ['docs/autonomous'],
    });
    expect(result.ok).toBe(false);
    expect(result.forbiddenChanges.some((c) => c.includes('fora do escopo'))).toBe(true);
    expect(result.gitDiff?.missionChanges).toContain('outside.txt');
    rmSync(dir, { recursive: true, force: true });
  });
});
