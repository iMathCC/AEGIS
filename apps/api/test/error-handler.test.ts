import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DomainError } from '@personal-os/domain';
import type { AppEnv } from '../src/env';
import { classifyDataStoreFailure, errorHandler } from '../src/middleware/error';

afterEach(() => vi.restoreAllMocks());

describe('classifyDataStoreFailure', () => {
  it('não classifica o que não é falha de dados', () => {
    expect(classifyDataStoreFailure('texto')).toBeNull();
    expect(classifyDataStoreFailure(new Error('qualquer coisa'))).toBeNull();
    expect(classifyDataStoreFailure(null)).toBeNull();
  });

  it('restrições de integridade são "constraint"', () => {
    for (const message of [
      'UNIQUE constraint failed: tasks.id',
      'FOREIGN KEY constraint failed',
      'NOT NULL constraint failed: x.y',
      'CHECK constraint failed: z',
      'SQLITE_CONSTRAINT',
    ]) {
      expect(classifyDataStoreFailure(new Error(message))).toBe('constraint');
    }
  });

  it('indisponibilidade e timeouts são "unavailable"', () => {
    for (const message of [
      'D1_ERROR: x',
      'database is locked',
      'request timed out',
      'fetch failed',
    ]) {
      expect(classifyDataStoreFailure(new Error(message))).toBe('unavailable');
    }
  });

  it('reconhece a falha pelo nome, mesmo aninhada em cause', () => {
    const inner = Object.assign(new Error('x'), { name: 'D1_THING' });
    const outer = new Error('wrapper', { cause: inner });
    expect(classifyDataStoreFailure(outer)).toBe('execution');
  });
});

function appThatThrows(error: unknown) {
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('requestId', 'req_teste');
    await next();
  });
  app.get('/boom', () => {
    throw error;
  });
  app.onError(errorHandler);
  return app;
}

describe('errorHandler: nunca vaza detalhes internos', () => {
  it('erro desconhecido vira 500 genérico com requestId, sem stack nem mensagem', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = 'SELECT * FROM users WHERE token = "segredo-super-sensivel"';
    const response = await appThatThrows(new Error(secret)).request('/boom');
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(JSON.parse(text).error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Erro interno.',
      requestId: 'req_teste',
    });
    expect(text).not.toContain('segredo');
    expect(text).not.toMatch(/SELECT|stack|at /);
    const logged = spy.mock.calls.map((call) => String(call[0])).join('\n');
    expect(logged).not.toContain('segredo');
    expect(logged).toContain('req_teste');
  });

  it('registra o nome do erro, mas não um nome com texto livre', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const named = (name: string) => Object.assign(new Error('x'), { name });
    for (const [error, expected] of [
      [new TypeError('x'), 'TypeError'],
      [named('ZodError'), 'ZodError'],
      [named('Falha de fulano'), 'UnknownError'],
      [named('Fulano'), 'UnknownError'],
    ] as const) {
      await appThatThrows(error).request('/boom');
      expect(JSON.parse(String(spy.mock.lastCall?.[0])).errorName).toBe(expected);
    }
  });

  it('falha de dados indisponível vira 503 e restrição vira 409, sem texto de SQL', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unavailable = await appThatThrows(new Error('D1_ERROR: no such table users')).request(
      '/boom',
    );
    const unavailableText = await unavailable.text();
    expect(unavailable.status).toBe(503);
    expect(unavailableText).not.toContain('no such table');
    const conflict = await appThatThrows(
      new Error('UNIQUE constraint failed: users.email'),
    ).request('/boom');
    const conflictText = await conflict.text();
    expect(conflict.status).toBe(409);
    expect(conflictText).not.toContain('users.email');
  });

  it('erros de domínio e HTTP mantêm o status e o código esperados', async () => {
    const domain = await appThatThrows(new DomainError('NOT_FOUND', 'Não achei.')).request('/boom');
    expect(domain.status).toBe(404);
    expect(((await domain.json()) as { error: unknown }).error).toMatchObject({
      code: 'NOT_FOUND',
      requestId: 'req_teste',
    });
    const http = await appThatThrows(new HTTPException(413, { message: 'grande' })).request(
      '/boom',
    );
    expect(http.status).toBe(413);
    expect(((await http.json()) as { error: { requestId: string } }).error.requestId).toBe(
      'req_teste',
    );
  });
});
