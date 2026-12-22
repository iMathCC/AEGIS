# Auditoria de segurança — ciclo 3 (2026-12-22)

Escopo: backup/restauração (`scripts/lib/d1-ops.mjs`, `backup-d1.mjs`, `restore-d1.mjs`), fluxo WebAuthn no cliente e higiene de branches.

## Backup e restauração — verificado
- Restauração só em banco **vazio**, com checksum (`data.sql`/`schema.sql`), allowlist de tabelas, schema/migrations conferidos e `--allow-remote` explícito para produção.
- `spawnSync` com vetor de argumentos (sem shell); diretório temporário via `mkdtemp`; ida e volta comparada como conjunto de linhas.
- `passkeys`, sessões, códigos de recuperação e tabelas de idempotência ficam fora do backup/export.

## Corrigido
| Gravidade | Achado | Correção |
|---|---|---|
| Média (privacidade local) | Diretório e arquivos de backup saíam legíveis por qualquer usuário da máquina (`0775`/`0664`) com dados privados | `umask 077` e `mkdir 0700` em `backup-d1.mjs`; `backup:drill` falha se grupo/outros tiverem acesso; backup de produção existente ajustado para `0700` |
| Baixa | Token de setup e código de recuperação permaneciam no estado do React após o uso | limpos assim que cumprem o papel |

## Confirmado sem mudança
- Cliente WebAuthn: segredos só em memória (nada em `localStorage`/`sessionStorage`); CSRF em memória; sem `console` com credenciais.
- `audit_log` append-only: triggers `no_update`/`no_delete`/`no_replace` com teste (`integrity.test.ts`, `core-schema.test.ts`).

## Branches
48 → 16. Apagadas apenas branches que eram ancestrais exatas da `main` (nada se perde; os PRs seguem acessíveis). Mantidas: `baseline/*`, `preserve/*`, `release/*`, `delivery/d55*`, `fix/d55*` (checkpoints citados no `CLAUDE.md`), `feat/d2-phase-4-google-mobile-auth` (decisão de não integrar), `chore/d2-deps-security-20261221` (superada; contém os commits do Google) e quatro `reconciliation/*` só com merges (conteúdo idêntico ao da `main`, verificado com `git merge-tree`). Exclusão automática pós-merge ativada.
