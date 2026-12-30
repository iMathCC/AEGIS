# Registro de branches

A `main` contém todo o trabalho entregue. Cada PR parte da `main`, passa pelos dois checks obrigatórios (`lint, typecheck, test e build` e `E2E Chromium`) e entra por merge commit; a branch remota é apagada no merge.

## Remoção na versão 1.0.1 (2026-12-27, autorizada pelo proprietário)

Ficam só a `main` e as tags. Os commits das branches contidas na `main` continuam alcançáveis por ela: `git branch <nome> <sha>` recria qualquer uma. As que têm commits próprios vão antes para um arquivo `git bundle` fora do repositório, verificado e recuperado em um clone de teste.

| Branch | Ponta (SHA) | Onde | Motivo |
|---|---|---|---|
| `archive/original-checkout-20261223` | `e19b2087c60f` | local | Estado arquivado do checkout original, com conteúdo idêntico ao de `preserve/local-d12-d37-snapshot-20261218`. Tem commit próprio: guardada em bundle. |
| `baseline/d55-origin-main-20261218` | `21036c409671` | local e remota | Contida na `main`. |
| `chore/d2-deps-security-20261221` | `05d48b80f58b` | local e remota | Superada pela `main`. Tem commits próprios: guardada em bundle. |
| `chore/dead-code` | `1e1fe4783f50` | local e remota | Contida na `main`. |
| `chore/deps-security-from-main-20261221` | `5d04dc649a4b` | local | Contida na `main`. |
| `chore/npm-audit-zero` | `7ef998a5414b` | local | Contida na `main`. |
| `chore/sonarjs-ci` | `524f26ff3d24` | local e remota | Contida na `main`. |
| `delivery/d2-phase-1-operational-cockpit` | `9de664022812` | local | Contida na `main`. |
| `delivery/d55-2-rebuild` | `378164ea66c8` | remota | Contida na `main`. |
| `delivery/d55-3-e2e-migration-auth` | `ccad20bb2b87` | remota | Contida na `main`. |
| `delivery/d55-4-security-hardening` | `3efb0b3d27d5` | remota | Contida na `main`. |
| `delivery/d55-5-physical-cross-device` | `64769413ceda` | remota | Contida na `main`. |
| `docs/audit-final` | `2f55118c6984` | local e remota | Contida na `main`. |
| `docs/audit-in-progress` | `ac2ab19ab371` | local e remota | Contida na `main`. |
| `docs/branches-and-e2e-required` | `8b3534107d0b` | local | Contida na `main`. |
| `docs/branches-cleanup` | `01344699a5bc` | local | Contida na `main`. |
| `docs/claude-md-and-handover-archive` | `b6d5ce65c849` | local | Contida na `main`. |
| `docs/claude-md-revision` | `41823f27319a` | local | Contida na `main`. |
| `docs/code-divergences` | `bd900eec1050` | local | Contida na `main`. |
| `docs/d2-g1-production-readonly` | `7bae637736e2` | local | Documentação obsoleta. Tem commit próprio: guardada em bundle. A cópia remota foi removida em 2026-12-25. |
| `docs/deploy-1.0.0` | ponta do PR que registrou o deploy | local e remota | Contida na `main` depois do merge. |
| `release/1.0.1` | ponta do PR da versão 1.0.1 | local e remota | Contida na `main` depois do merge. |
| `docs/deploy-1.0.1` | ponta do PR que registrou o deploy da 1.0.1 | local e remota | Contida na `main` depois do merge. |
| `docs/d2-production-release-plan` | `e7b722309a24` | local | Contida na `main`. |
| `docs/deploy-32-pwa-prompt` | `5eb9e46bcc27` | local | Contida na `main`. |
| `docs/deploy-33-login-sessions` | `a1c5bff52a1d` | local | Contida na `main`. |
| `docs/deploy-34-csrf-two-tabs` | `b55bab6c5656` | local | Contida na `main`. |
| `docs/deploy-35-planning-split` | `e26685806619` | local | Contida na `main`. |
| `docs/deploy-36-planning-race` | `68a3e22587e3` | local | Contida na `main`. |
| `docs/deploy-37-audit-reason` | `5a8bce714865` | local | Contida na `main`. |
| `docs/deploy-38-remaining-defects` | `84b3d2c02eb3` | local | Contida na `main`. |
| `docs/deploy-39-41-defects` | `cd3c9933bca9` | local e remota | Contida na `main`. |
| `docs/license-and-maintenance` | `3eb43d9608d8` | local e remota | Contida na `main`. |
| `docs/readme-portfolio` | `0a274a7579c7` | local | Contida na `main`. |
| `docs/release-6-32` | `2a34032d9e9f` | local | Contida na `main`. |
| `docs/release-6-33` | `b047873d8996` | local | Contida na `main`. |
| `docs/release-6-44` | `7e8384531b30` | local e remota | Contida na `main`. |
| `docs/release-6-45` | `000eb2af50e3` | local e remota | Contida na `main`. |
| `feat/d2-phase-4-google-mobile-auth` | `cb8498817304` | local e remota | Login por Google, QR e e-mail, rejeitado (PR #17). Tem commits próprios: guardada em bundle. |
| `feat/d2-phase-8-themes` | `ad0a8f6a2c80` | local | Contida na `main`. |
| `feat/notebook-rep-range` | `7ab843f0f65f` | local | Contida na `main`. |
| `feat/ops-routine` | `17397e39b89a` | local | Contida na `main`. |
| `feat/session-browser-summary` | `9392e87e8aae` | local | Contida na `main`. |
| `fix/audit-revocation-reason` | `33e1327eb9f0` | local | Contida na `main`. |
| `fix/blocked-alert-open-tasks` | `a51c53320c97` | local e remota | Contida na `main`. |
| `fix/concurrent-edits-remaining` | `3d9b48da454e` | local e remota | Contida na `main`. |
| `fix/csrf-stale-tab` | `d76111d07057` | local | Contida na `main`. |
| `fix/csrf-two-tabs` | `1e3ae846078c` | local | Contida na `main`. |
| `fix/d1-id-lists` | `821b5700066d` | local e remota | Contida na `main`. |
| `fix/d55-5-timezone-settings` | `c85ab34e8328` | remota | Contida na `main`. |
| `fix/days-until` | `1b8b086ce64e` | local e remota | Contida na `main`. |
| `fix/decision-adaptation` | `472a8cf7cd10` | local e remota | Contida na `main`. |
| `fix/finance-integrity` | `209e0ff7d7bb` | local e remota | Contida na `main`. |
| `fix/goal-status-consistency` | `3349efc1b336` | local e remota | Contida na `main`. |
| `fix/life-second-page` | `e6b4a687fd39` | local e remota | Contida na `main`. |
| `fix/life-totals` | `813689a23cea` | local e remota | Contida na `main`. |
| `fix/list-paging-and-messages` | `df6e7bdf9eac` | local e remota | Contida na `main`. |
| `fix/local-dates-and-time` | `a324de13f0b9` | local e remota | Contida na `main`. |
| `fix/login-stale-session-limit` | `0c6ccab47b78` | local | Contida na `main`. |
| `fix/notebook-mistyped-date` | `346da429054e` | local e remota | Contida na `main`. |
| `fix/notebook-units` | `8a76bf8d24c1` | local e remota | Contida na `main`. |
| `fix/open-audit-items` | `786d006b46a1` | local e remota | Contida na `main`. |
| `fix/personal-records-if-match` | `c44c56600d19` | local | Contida na `main`. |
| `fix/planning-concurrent-edits` | `2f141c925db1` | local | Contida na `main`. |
| `fix/planning-remaining-bugs` | `6285d6bdd036` | local | Contida na `main`. |
| `fix/prioritization-open-items` | `7867f7fb9f59` | local e remota | Contida na `main`. |
| `fix/project-milestone` | `d36f57cef79b` | local e remota | Contida na `main`. |
| `fix/pwa-prompt-auth` | `8f319404f96d` | local | Contida na `main`. |
| `fix/record-links` | `e514bc757e4d` | local e remota | Contida na `main`. |
| `fix/review-regressions` | `24e6b2cf50b8` | local e remota | Contida na `main`. |
| `fix/safety-net-triggers-backup` | `3d0c8ccc2896` | local e remota | Contida na `main`. |
| `fix/sessions-cleanup` | `673ccb16e09f` | local e remota | Contida na `main`. |
| `fix/sonar-findings` | `c2cc973c8d20` | local e remota | Contida na `main`. |
| `fix/tasks-deleted-links` | `91ce61408e48` | local e remota | Contida na `main`. |
| `fix/tasks-goals-search` | `cbcdcc354747` | local e remota | Contida na `main`. |
| `fix/typed-data` | `339a6c12f1cb` | local e remota | Contida na `main`. |
| `fix/vision-edit-version` | `177494806768` | local e remota | Contida na `main`. |
| `fix/web-current-day` | `ee3c85506215` | local e remota | Contida na `main`. |
| `fix/web-retry-and-session` | `80050b24f7b0` | local e remota | Contida na `main`. |
| `fix/weekly-review-retry` | `606fad445f07` | local e remota | Contida na `main`. |
| `perf/lazy-pages` | `2e60608d5175` | local e remota | Contida na `main`. |
| `preserve/local-d12-d37-snapshot-20261218` | `f47de871c098` | remota | Cópia do trabalho local antigo, anterior à reconciliação. Tem commit próprio: guardada em bundle. |
| `quality/d2-phase-2-e2e-cockpit` | `8903b6a675d5` | local | Contida na `main`. |
| `quality/d2-phase-3-physical-validation` | `b3ecaa65175f` | local | Contida na `main`. |
| `reconciliation/d1-phase-2a-foundation-auth` | `c97f882c75ad` | local | Contida na `main`. |
| `reconciliation/d1-phase-2b1-studies-goals` | `c49fe8757599` | local | Contida na `main`. |
| `reconciliation/d1-phase-2b2-tasks-projects-execution` | `3aba10e6aa6f` | local | Contida na `main`. |
| `reconciliation/d1-phase-2b3-planning-life` | `fdf0e16c2b08` | local | Contida na `main`. |
| `reconciliation/d1-phase-2b4-observations` | `1ab1ea64540c` | local | Contida na `main`. |
| `reconciliation/d1-phase-2b5-intelligence` | `cbfb29c4e8a1` | local | Contida na `main`. |
| `refactor/complexity` | `a2bace1a50eb` | local e remota | Contida na `main`. |
| `refactor/planning-service-split` | `61190bcfa705` | local | Contida na `main`. |
| `refactor/route-helpers` | `43105ccd2314` | local e remota | Contida na `main`. |
| `release/d35-d40-curated-20261128` | `0b72d8308e48` | remota | Contida na `main`. |
| `test/api-coverage` | `6382e7496275` | local e remota | Contida na `main`. |
| `test/domain-coverage` | `8055c18662d9` | local e remota | Contida na `main`. |
| `test/planning-characterization` | `0d1900966ba5` | local | Contida na `main`. |
| `test/web-logic` | `55e747e7acb1` | local e remota | Contida na `main`. |
| `perf/today-review-queries` | ponta do PR #164 | local e remota | Contida na `main` depois do merge. |
| `release/1.0.0` | ponta do PR que criou esta lista | local e remota | Contida na `main` depois do merge. |

## Removidas em 2026-12-25 (por decisão do proprietário)

Branches remotas redundantes. Para recriar qualquer uma: `git branch <nome> <sha>` (o objeto continua no repositório local e, por um tempo, no GitHub).

| Branch | Ponta (SHA) | Motivo |
|---|---|---|
| `reconciliation/d1-phase-2a-foundation-auth` | `a7092cd` | Só commits de merge; conteúdo na `main`. |
| `reconciliation/d1-phase-2b1-studies-goals` | `affa2e1` | Idem. |
| `reconciliation/d1-phase-2b3-planning-life` | `1e92ea2` | Idem. |
| `reconciliation/d1-phase-2b4-observations` | `f4c6b56` | Idem. |
| `docs/d2-g1-production-readonly` | `7bae637` | 1 commit de documentação obsoleto (o deploy citado consta no plano de release). |

## Remoção de 2026-12-30 (autorizada pelo proprietário)

Branches remotas que ficaram depois dos merges dos PRs #171 e #173. As duas estão contidas na `main`; `git branch <nome> <sha>` recria qualquer uma.

| Branch | Ponta (SHA) | Onde | Motivo |
|---|---|---|---|
| `feat/tracker-diario` | `bbb27a558c85` | remota | Contida na `main` (PR #171). |
| `feat/conector-claude` | `ca050e16d391` | remota | Contida na `main` (PR #173). |
