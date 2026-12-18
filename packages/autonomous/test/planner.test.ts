import { describe, expect, it } from 'vitest';
import { selectNextMission } from '../src/planner.js';
import { createInitialState } from '../src/state.js';

const missions = [
  {
    id: 'a',
    title: 'A',
    objective: 'a',
    justification: '',
    priority: 10,
    dependencies: [],
    scope: [],
    acceptanceCriteria: [],
    safetyLimits: [],
    validation: [],
    maxAttempts: 1,
    timeoutMs: 1000,
  },
  {
    id: 'b',
    title: 'B',
    objective: 'b',
    justification: '',
    priority: 20,
    dependencies: ['a'],
    scope: [],
    acceptanceCriteria: [],
    safetyLimits: [],
    validation: [],
    maxAttempts: 1,
    timeoutMs: 1000,
  },
];

describe('planner', () => {
  it('seleciona próxima elegível por prioridade e dependência', () => {
    const s = createInitialState();
    expect(selectNextMission(missions, s)?.id).toBe('a');
    expect(selectNextMission(missions, { ...s, completedMissionIds: ['a'] })?.id).toBe('b');
  });

  it('não seleciona missão duplicada/concluída', () => {
    const s = { ...createInitialState(), completedMissionIds: ['a', 'b'] };
    expect(selectNextMission(missions, s)).toBeNull();
  });
});
