import { expect, it } from 'vitest';
import * as stored from '../src/lib/stored-values';

it.each([
  ['asTaskStatus', 'blocked', 'todo'],
  ['asProjectStatus', 'archived', 'planned'],
  ['asMilestoneStatus', 'cancelled', 'pending'],
  ['asPriority', 'critical', 'medium'],
  ['asGoalStatus', 'achieved', 'draft'],
  ['asGoalHorizon', 'long', 'medium'],
  ['asProgressMode', 'hybrid', 'manual'],
  ['asHistoryAction', 'restore', 'update'],
] as const)('%s mantém o valor conhecido e neutraliza o desconhecido', (name, known, neutral) => {
  expect(stored[name](known)).toBe(known);
  expect(stored[name]('valor-do-futuro')).toBe(neutral);
});
