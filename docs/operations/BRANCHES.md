# Mapa de branches (2026-12-23)

A `main` contém todo o trabalho entregue. Cada PR novo parte da `main`, passa pelos dois checks obrigatórios (`lint, typecheck, test e build` e `E2E Chromium`) e é mergeado com merge commit; a branch remota é apagada no merge.

## Mantidas de propósito (não apagar sem decisão do proprietário)

| Branch | Por quê |
|---|---|
| `preserve/local-d12-d37-snapshot-20261218` | Snapshot do checkout local original, antes da reconciliação. Preservação do trabalho histórico. |
| `baseline/d55-origin-main-20261218` | Linha de base do histórico remoto original. |
| `delivery/d55-*`, `release/d35-d40-curated-20261128`, `fix/d55-5-timezone-settings` | Entregas históricas já contidas na `main` (0 commits à frente). |
| `reconciliation/d1-*` | Cadeia da reconciliação; o conteúdo já está na `main` (só restam commits de merge). |
| `feat/d2-phase-4-google-mobile-auth` | Login por Google/QR/e-mail, **rejeitado** pelo proprietário (PR #17 fechado). Mantida como registro da decisão. Não integrar. |
| `chore/d2-deps-security-20261221` | Atualização de dependências superada pela `main` (por exemplo, `wrangler` 4.176.1 contra 4.177.0), mais o commit do login Google. Não integrar. |
| `docs/d2-g1-production-readonly` | 1 commit de documentação obsoleto (o deploy citado já está registrado na `main`). |

## Verificação desta limpeza

- Nenhum commit útil fora da `main`: `git cherry` e a comparação de conteúdo mostram apenas os itens acima.
- Foram removidas só as branches **locais** já contidas na `main` (82 para 18); os commits seguem alcançáveis pela `main`. Worktrees com trabalho não foram tocados; foram podados apenas 3 registros de worktrees em `/tmp` que já não existiam em disco (HEAD `9794b82`, contido na `main`).
- O checkout `/home/matheus/Projects/personal-OS` não foi alterado: continua em commit antigo, com alterações locais e arquivos não rastreados preservados.
