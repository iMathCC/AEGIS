import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Pisos logo abaixo do nível medido em 2026-12-22 (86,3% / 73,4%): só impedem regressão.
      thresholds: { lines: 84, branches: 70 },
    },
  },
});
