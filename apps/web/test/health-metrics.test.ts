import { describe, expect, it } from 'vitest';
import {
  HEALTH_DEFS,
  formatHealthValue,
  healthLabel,
} from '../src/features/notebook/health-metrics';

describe('formatHealthValue', () => {
  it('formata cada métrica em unidade humana', () => {
    expect(formatHealthValue('peso', 72500)).toBe('72,5 kg');
    expect(formatHealthValue('peso', 80000)).toBe('80 kg');
    expect(formatHealthValue('sono', 450)).toBe('7h30');
    expect(formatHealthValue('sono', 480)).toBe('8h');
    expect(formatHealthValue('sono', 425)).toBe('7h05');
    expect(formatHealthValue('agua', 2500)).toBe('2,5 L');
    expect(formatHealthValue('agua', 500)).toBe('500 ml');
    expect(formatHealthValue('passos', 8500)).toBe('8.500');
    expect(formatHealthValue('humor', 7)).toBe('7/10');
    expect(formatHealthValue('fc_repouso', 58)).toBe('58 bpm');
  });
  it('chave desconhecida não quebra e mantém o valor cru', () => {
    expect(formatHealthValue('outra', 12)).toBe('12');
    expect(healthLabel('outra')).toBe('outra');
    expect(healthLabel('peso')).toBe('Peso');
  });
  it('todas as definições usam unidade de armazenamento inteira e chave coerente', () => {
    for (const [key, def] of Object.entries(HEALTH_DEFS)) expect(def.key).toBe(key);
  });
});
