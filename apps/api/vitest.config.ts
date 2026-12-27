import { existsSync } from 'node:fs';
import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// A config local com valores dummy não é versionada; em clone limpo usamos o exemplo.
const localConfigPath = './wrangler.local.toml';
const configPath = existsSync(localConfigPath) ? localConfigPath : './wrangler.local.example.toml';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    // Runners lentos do CI estouraram o limite padrão de 10 s no setup de passkey (flaky).
    hookTimeout: 30_000,
    coverage: {
      // O runtime dos Workers não expõe a cobertura do V8.
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary'],
      // Metas do projeto; o arquivo sem teste também conta.
      thresholds: { lines: 90, branches: 85 },
    },
  },
});
