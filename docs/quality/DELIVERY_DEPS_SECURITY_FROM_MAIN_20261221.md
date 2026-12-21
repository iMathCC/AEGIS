# Dependências: correção do `npm audit` a partir de `main` (2026-12-21)

- **Branch:** `chore/deps-security-from-main-20261221` (base `origin/main` `896d560`)
- **Motivo:** o CI de todas as branches D1/D2 falha apenas no passo "Auditoria de dependências" (`npm audit --audit-level=high`), por avisos publicados depois de 29/11. `main` também falharia hoje. Esta correção vai na base para destravar a pilha.
- **Mudança (apps/api, devDependencies, versões exatas):** `wrangler` 4.166.0 → 4.176.1; `@cloudflare/vitest-plugin` 1.9.0 → 1.13.1; `cross-spawn` (transitivo) 7.0.6 → 7.1.2 via `npm update`. Lockfile regenerado.
- **Audit:** 13 (1 crítica, 4 altas, 8 moderadas) → **8 moderadas, 0 altas, 0 críticas**; `--audit-level=high` sai com 0; `--omit=dev` = 0. Restantes (só dev/build): `drizzle-kit`→`@esbuild-kit`→`esbuild` e `vite-plugin-pwa`→`workbox-build`→`glob`/`minimatch`; o "fix" do npm é downgrade e não foi aplicado (`--force` não usado).
- **Validação (Node 24.24.0, clone limpo de `main`):** format, lint, typecheck, build OK; testes 41 arquivos / 236 testes, 0 falhas (domain/shared 36, web 46, api 154).
- **Não executado:** E2E Playwright, `backup:drill`, validação física. Mudança só de devDependencies; sem alteração de código de produto, migrations ou configuração de produção.
- **Produção:** não alterada.
