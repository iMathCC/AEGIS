import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.doUnmock('@/features/today/quick-input');
  vi.resetModules();
});

it('validação da captura: carrega sob demanda; se faltar, explica em português', async () => {
  const ok = await import('@/features/today/load-quick-input');
  const { buildQuickTaskInput } = await ok.loadQuickInput();
  expect(typeof buildQuickTaskInput).toBe('function');

  vi.resetModules();
  vi.doMock('@/features/today/quick-input', () => {
    throw new TypeError('Failed to fetch dynamically imported module');
  });
  const broken = await import('@/features/today/load-quick-input');
  expect(() => broken.warmQuickInput()).not.toThrow();
  await expect(broken.loadQuickInput()).rejects.toThrow(/Confira a conexão e tente de novo/);
});
