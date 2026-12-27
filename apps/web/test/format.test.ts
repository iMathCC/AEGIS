import { describe, expect, it } from 'vitest';
import { formatClock, formatDay } from '@/features/dashboard/format';

describe('formatação no fuso do usuário', () => {
  it('escreve por extenso o dia local recebido, sem converter fuso', () => {
    expect(formatDay('2026-11-20')).toBe('Sexta-feira, 20 de novembro');
    expect(formatDay('2026-11-21')).toBe('Sábado, 21 de novembro');
  });

  it('formata horários com o mesmo fuso', () => {
    expect(formatClock('2026-11-21T02:30:00.000Z', 'America/Sao_Paulo')).toBe('23:30');
  });
});
