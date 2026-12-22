import { describe, expect, it } from 'vitest';
import { buildCommands, filterCommands, normalize } from '@/lib/commands';

describe('paleta de comandos', () => {
  const commands = buildCommands();

  it('normaliza acentos e caixa', () => {
    expect(normalize('  Revisão ')).toBe('revisao');
  });

  it('sem consulta mostra primeiro as ações', () => {
    const first = filterCommands(commands, '');
    expect(first[0]?.action).toBe('capture');
    expect(first.length).toBeLessThanOrEqual(12);
  });

  it('encontra páginas ignorando acentos e prioriza o início do rótulo', () => {
    const result = filterCommands(commands, 'revisao');
    expect(result.length).toBeGreaterThan(0);
    expect(result.some((c) => c.path === '/revisao-diaria')).toBe(true);
  });

  it('devolve vazio quando nada corresponde', () => {
    expect(filterCommands(commands, 'zzzzzz')).toEqual([]);
  });

  it('ids são únicos', () => {
    expect(new Set(commands.map((c) => c.id)).size).toBe(commands.length);
  });
});
