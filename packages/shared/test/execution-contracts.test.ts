import { describe, expect, it } from 'vitest';
import {
  createProjectBodySchema,
  createTaskBodySchema,
  listProjectsQuerySchema,
  projectCursorSchema,
  taskCursorSchema,
  updateTaskBodySchema,
} from '../src';

describe('contratos da camada de execução', () => {
  it('aceita apenas situações e prioridades do contrato', () => {
    expect(createProjectBodySchema.safeParse({ title: 'Projeto', status: 'planned' }).success).toBe(
      true,
    );
    expect(createProjectBodySchema.safeParse({ title: 'Projeto', status: 'doing' }).success).toBe(
      false,
    );
    expect(createProjectBodySchema.safeParse({ title: 'Projeto', priority: 3 }).success).toBe(
      false,
    );
    expect(createTaskBodySchema.safeParse({ title: 'Tarefa', status: 'done' }).success).toBe(false);
  });

  it('rejeita datas impossíveis, ordem invertida e campos desconhecidos', () => {
    expect(
      createProjectBodySchema.safeParse({
        title: 'Projeto',
        startDate: '2026-13-01',
      }).success,
    ).toBe(false);
    expect(
      createProjectBodySchema.safeParse({
        title: 'Projeto',
        startDate: '2026-12-01',
        targetDate: '2026-11-01',
      }).success,
    ).toBe(false);
    expect(listProjectsQuerySchema.safeParse({ limit: '10', offset: '5' }).success).toBe(false);
  });

  it('valida dependências duplicadas e versão obrigatória', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(
      createTaskBodySchema.safeParse({ title: 'Tarefa', dependencyIds: [id, id] }).success,
    ).toBe(false);
    expect(updateTaskBodySchema.safeParse({ title: 'Tarefa' }).success).toBe(false);
    expect(taskCursorSchema.safeParse('task:not-a-uuid').success).toBe(false);
    expect(projectCursorSchema.safeParse('planned:not-a-uuid:also-bad').success).toBe(false);
  });
});
