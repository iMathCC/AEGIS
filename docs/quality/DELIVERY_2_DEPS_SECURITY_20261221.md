# Delivery — Estabilização em Node 24 e correção de dependências (2026-12-21)

- **Branch:** `chore/d2-deps-security-20261221` (base `cb84988`, ponta de `feat/d2-phase-4-google-mobile-auth`)
- **Escopo:** (1) validar a ponta da fase 4 em Node 24 em clone limpo; (2) tratar vulnerabilidades do `npm audit`. Sem deploy, merge, migration remota ou escrita em produção.

## Validação da base `cb84988` (Node v24.24.0 / npm 11.21.3, worktree limpo)
format:check, lint, typecheck, build e `backup:drill` aprovados; testes: 79 arquivos / 554 testes (domain 159, web 110, api 285), 0 falhas.

## Dependências
| Pacote (apps/api, devDependency) | Antes | Depois |
|---|---|---|
| wrangler | 4.166.0 | 4.176.1 |
| @cloudflare/vitest-plugin | 1.9.0 | 1.13.1 |
| cross-spawn (transitivo, `npm update`) | 7.0.6 | 7.1.2 |

`npm audit`: 13 (1 crítica, 4 altas, 8 moderadas) → **8 moderadas, 0 altas, 0 críticas**. `npm audit --omit=dev`: 0.

**Restantes (moderadas, só dev/build, não corrigidas de propósito):** `drizzle-kit` → `@esbuild-kit/*` → `esbuild` (servidor de dev); `vite-plugin-pwa` → `workbox-build` → `glob`/`minimatch`. O "fix" do npm é um downgrade (`drizzle-kit@0.18.1`, `vite-plugin-pwa@1.1.0`) — não aplicado; `--force` não usado. Reavaliar quando houver versão corrigida upstream.

## Testes após a atualização
format:check, lint, typecheck, build, `db:generate` (sem diff de migrations): OK. Testes: mesmos 79 arquivos / 554 testes, 0 falhas.

## Não executado
E2E Playwright, `backup:drill` após a atualização, validação física, qualquer verificação de produção. Lockfile com diff grande (árvore do wrangler/miniflare); revisar no PR.

## Estado de produção
Não alterado. SHA do commit/PR: ver rodapé do handover após o push.
