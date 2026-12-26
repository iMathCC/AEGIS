import { describe, expect, it } from 'vitest';
import { failureMessage } from '../src/features/life/shared-helpers';
import { ApiError } from '../src/lib/api';

describe('mensagens de falha ao usuário', () => {
  it('conflito e regra de negócio mostram a mensagem do servidor', () => {
    expect(failureMessage(new ApiError(409, 'CONFLICT', 'Foi alterado em outro lugar.'))).toBe(
      'Foi alterado em outro lugar.',
    );
  });
  it('limite de requisições é explicado sem código técnico', () => {
    const text = failureMessage(new ApiError(429, 'RATE_LIMITED', 'x'));
    expect(text).toContain('Aguarde');
    expect(text).not.toContain('RATE_LIMITED');
  });
  it('erro do servidor não afirma o que não sabe: diz que repetir é seguro', () => {
    expect(failureMessage(new ApiError(503, 'INTERNAL', 'x'))).toContain('não grava em dobro');
  });
  it('falta de rede (TypeError do fetch) fica em português', () => {
    expect(failureMessage(new TypeError('Failed to fetch'))).toContain('Sem conexão');
  });
  it('validação mantém código e mensagem; desconhecido tem texto padrão', () => {
    expect(failureMessage(new ApiError(400, 'VALIDATION_ERROR', 'Dados inválidos.'))).toBe(
      'VALIDATION_ERROR: Dados inválidos.',
    );
    expect(failureMessage('boom')).toBe('Não foi possível concluir a operação.');
  });
});
