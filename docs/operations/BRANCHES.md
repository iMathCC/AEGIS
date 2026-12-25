# Mapa de branches (2026-12-23)

A `main` contém todo o trabalho entregue. Cada PR novo parte da `main`, passa pelos dois checks obrigatórios (`lint, typecheck, test e build` e `E2E Chromium`) e é mergeado com merge commit; a branch remota é apagada no merge.

## Mantidas de propósito (não apagar sem decisão do proprietário)

| Branch | Por quê |
|---|---|
| `preserve/local-d12-d37-snapshot-20261218` | Snapshot do checkout local original, antes da reconciliação. Preservação do trabalho histórico. |
| `baseline/d55-origin-main-20261218` | Linha de base do histórico remoto original. |
| `delivery/d55-*`, `release/d35-d40-curated-20261128`, `fix/d55-5-timezone-settings` | Entregas históricas já contidas na `main` (0 commits à frente). |
| `feat/d2-phase-4-google-mobile-auth` | Login por Google/QR/e-mail, **rejeitado** pelo proprietário (PR #17 fechado). Mantida como registro da decisão. Não integrar. |
| `chore/d2-deps-security-20261221` | Atualização de dependências superada pela `main` (por exemplo, `wrangler` 4.176.1 contra 4.177.0), mais o commit do login Google. Não integrar. |

## Verificação desta limpeza

- Nenhum commit útil fora da `main`: `git cherry` e a comparação de conteúdo mostram apenas os itens acima.
- Foram removidas só as branches **locais** já contidas na `main` (82 para 18); os commits seguem alcançáveis pela `main`. Worktrees com trabalho não foram tocados; foram podados apenas 3 registros de worktrees em `/tmp` que já não existiam em disco (HEAD `9794b82`, contido na `main`).
- O checkout `/home/matheus/Projects/personal-OS` não foi alterado: continua em commit antigo, com alterações locais e arquivos não rastreados preservados.

## Removidas em 2026-12-25 (por decisão do proprietário)

Branches remotas redundantes. Para recriar qualquer uma: `git branch <nome> <sha>` (o objeto continua no repositório local e, por um tempo, no GitHub) ou pelo `repo.bundle` do backup de preservação.

| Branch | Ponta (SHA) | Motivo |
|---|---|---|
| `reconciliation/d1-phase-2a-foundation-auth` | `a7092cd` | Só commits de merge; conteúdo na `main`. |
| `reconciliation/d1-phase-2b1-studies-goals` | `affa2e1` | Idem. |
| `reconciliation/d1-phase-2b3-planning-life` | `1e92ea2` | Idem. |
| `reconciliation/d1-phase-2b4-observations` | `f4c6b56` | Idem. |
| `docs/d2-g1-production-readonly` | `7bae637` | 1 commit de documentação obsoleto (o deploy citado consta no plano de release). |
