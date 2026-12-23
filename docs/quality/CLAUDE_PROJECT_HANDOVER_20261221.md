> **Arquivado em 2026-12-23.** Este é o estado do projeto em 2026-12-21. Para o estado atual, veja `docs/STATUS.md` e `docs/operations/PRODUCTION_RELEASE_PLAN_D2.md`.

# Handover — Claude Code assume o Personal OS

- **Data:** 2026-12-21
- **Natureza:** inspeção somente leitura. Nenhum código alterado, nenhum merge/deploy/migration remota, nenhuma escrita em produção. Único arquivo criado: este documento (não commitado).
- **Base:** `CLAUDE.md` (raiz, não rastreado) comparado com evidências do repositório. Auditorias existentes foram reutilizadas, não refeitas.

## 1. Estado real do projeto

### Git (verificado)

| Item | Fato |
|---|---|
| Checkout principal | `/home/matheus/Projects/personal-OS`, branch `main`, HEAD `9794b82` (27/11), **19 commits atrás** de `origin/main` (`896d560`, merge do PR #6, 29/11). `9794b82` é ancestral de `origin/main`. |
| Working tree principal | **Sujo: 270 entradas** (77 arquivos modificados, ~190 não rastreados + `CLAUDE.md`). Migrations 0004–0013, módulos adaptation/decision/execution/goals/intelligence/life/observations/planning/projects/tasks, `packages/autonomous`, docs. |
| Preservação | **Verificada por hash:** todos os 383 arquivos modificados/não rastreados do checkout existem byte a byte em `origin/preserve/local-d12-d37-snapshot-20261218` (`f47de87`). Única exceção: `CLAUDE.md`. Há também bundle em `/home/matheus/Projects/personal-os-preservation/20261218-1912-entrega1-fase1/` (repo.bundle, diffs, checksums). |
| Worktrees | 11 em `personal-os-worktrees/` (baseline, recon 2a–2b5, delivery d2-p1, quality d2-p2/p3, feat d2-p4); todas com SHA local = remoto. Há 3 worktrees `/tmp/opencode/*` **prunable** (diretório não existe mais). |
| Branches remotas | Cadeia linear: `origin/main` → … → `reconciliation/2a…2b5` → `delivery/d2-phase-1` (`9de6640`) → `quality/d2-phase-2` (`8903b6a`) → `quality/d2-phase-3` (`b3ecaa6`) → `feat/d2-phase-4-google-mobile-auth` (`cb84988`, **24 commits à frente de `origin/main`**, 138 arquivos). Todos os SHAs batem com `git ls-remote`. |
| Pull Requests | Merged: #1–#6 (D35–D40 curado, D55.2–D55.5). **Abertos em 2026-12-21 (pilha, nenhum mesclado):** #8 `main`←2a, #9←2b1, #10←2b2, #11←2b3, #12←2b4, #13←2b5, #14←D2 F1, #15←D2 F2, #16←D2 F3, #17←D2 F4 (Google), e #7 (dependências) sobre a F4. Mesclar em ordem #8→#17, depois #7. Descrições de migrations nos PRs #10–#11 são aproximadas; o relatório de cada fase prevalece. |

### Entregas e validações (conforme relatórios, não reexecutadas por mim)

| Entrega | Estado | Evidência |
|---|---|---|
| D1 Fundação (auth passkeys, recuperação, sessões, audit, backup/restore, migrations 0000–0014) | Implementada e publicada nas branches. Testes automatizados verdes por relatório. | `DELIVERY_1_PHASE_*`, `DELIVERY_D55_*` |
| D2.1 Cockpit operacional | Implementado, em branch (`9de6640`). | `DELIVERY_2_PHASE_1_*` |
| D2.2 E2E do fluxo diário | Chromium 16 ✔; Firefox 6 ✔ / 10 ignorados (sem autenticador virtual CDP); total 22 ✔ / 0 falhas / 10 ignorados. Só local isolado. | `DELIVERY_2_PHASE_2_*` |
| D2.3 Validação física | **Só a Etapa A concluída** (passkey real no Edge, computador). Etapas B–I pendentes. | `DELIVERY_2_PHASE_3_*` |
| D2.4 Google OIDC + aprovação móvel + código por e-mail | **Já implementada** em branch (ver divergência 1). 554 testes ✔ por relatório; sem validação física, sem credenciais Google/Brevo. | `DELIVERY_2_PHASE_4_*`, ADR-0025 |

### Produção

**Não comprovável sem Cloudflare/rede autenticada; não tentei.** Documentado: deploy inicial em `personal-os.imathscc.workers.dev` com rotação de setup token (commit `25805de`, anterior às fases D1/D2). D49 classificou o repositório como **NOT READY FOR PRODUCTION** (nov/2026). Nada indica que D1.2b, D2.* ou a migration 0015 estejam em produção; o D1 remoto está em versão **desconhecida**.

## 2. Evidências consultadas

`CLAUDE.md`; `git status/log/branch/worktree/ls-remote`; hash de todos os arquivos sujos vs snapshot; `docs/autonomous/CURRENT_STATE.md` e `KNOWN_ISSUES.md`; `DELIVERY_2_PHASE_3_*`, `DELIVERY_2_PHASE_4_*`, `DELIVERY_D55_5`, `DELIVERY_1_PHASE_1_*`; `docs/quality/` das branches; `npm audit` (read-only, no worktree da fase 4); `rate-limit.ts` da fase 4; presença de `/tmp/opencode` e do diretório de preservação.

**Atualização 2026-12-21 (Node 24.24.0 em `~/.local/node24-dl`, worktree limpo `personal-os-worktrees/stabilize-d2-p4-20261221`):** na ponta da F4 (`cb84988`) format, lint, typecheck, build e `backup:drill` passaram; **79 arquivos / 554 testes, 0 falhas** (reconcilia a contagem). **Ainda não executado:** E2E Playwright, validação física, consulta a Cloudflare. O Node do sistema segue v18; usar o Node 24 acima.

## 3. Diferenças em relação ao CLAUDE.md

1. **Fase 4 de autenticação já foi implementada.** O CLAUDE.md §7 diz que Google/QR/e-mail é "proposta em investigação, não implementação autorizada". Existe `feat/d2-phase-4-google-mobile-auth` com código, migration 0015 e ADR-0025, publicado no GitHub, sem merge e sem deploy. Não viola a restrição de produção, mas contradiz o status descrito. **Decisão do proprietário necessária** (§9, item 3). A implementação segue as restrições do §7 (sem senha Google, fail-closed sem provedor de e-mail, `503` explícito, sem código em logs/respostas).
2. **A conta/ambiente local "preservado" não existe mais.** O ambiente físico vivia em `/tmp/opencode/d2p3-physical-env` (D1 local, CA, certs); `/tmp/opencode` não existe. A conta de teste local, seus 10 códigos de recuperação e o CA no celular dependem de recriar o ambiente (`npm run physical:env`). Era conta de teste, não de produção; a passkey no perfil do Edge fica órfã. Reforça o princípio "nada só em `/tmp`".
3. **O checkout principal está atrás de `origin/main`** e em histórico divergente do trabalho D2: tudo de D2 está em branches, nenhuma está em `main`. O CLAUDE.md cita o checkout como "fonte a preservar" — confirmado e preservado em `f47de87` + bundle.
4. **Contagem de testes:** CLAUDE.md cita 84/558 (fase 2.2); a ponta da F4 tem **79 arquivos/554 testes**, reproduzido por mim em Node 24. A diferença é de escopo entre fases; não persegui.
5. **`CURRENT_STATE.md`/`KNOWN_ISSUES.md` estão desatualizados** (parados em 28/11; mencionam `origin/main` `644c38e`, hoje `896d560`). `D49-DOC-001` continua aberto.
6. **D49-SEC-001 (rate-limit de adaptation/observations):** corrigido na branch da fase 4 (prefixos presentes); o checkout sujo local continua sem a correção.

## 4. Entregas concluídas (com ressalvas)

D1 em código e testes automatizados; D2.1 cockpit; D2.2 E2E isolado; preparação D2.3; implementação D2.4. **Nenhuma está validada fisicamente além da Etapa A, mergeada em `main` ou comprovadamente em produção.**

## 5. Pendências prioritárias

1. PRs #8–#17 abertos, **aguardando sua revisão**; `main` ainda não contém o produto atual.
2. Validação física Etapas B–I (e Android híbrido, que falhou: "sem passkeys disponíveis").
3. ~~Reexecutar a suíte em Node 24 (D49-VAL-001)~~ — feito para a ponta da F4 (exceto E2E). Falta E2E em Node 24.
4. Estado de produção desconhecido (versão do Worker, migrations do D1 remoto, secrets).
5. Entrega 2 incompleta no produto: planejamento semanal, revisões e exportação pela UI (hoje só scripts) não confirmados.
6. Identidade visual insatisfatória; exige alinhamento antes de reformulação.
7. Docs operacionais desatualizados (D49-DOC-001).

## 6. Riscos técnicos

- Pilha linear de 20+ commits sem PR; revisão e merge de um bloco gigante (~32 mil linhas só na fase 4).
- Migrations 0004–0013 vêm da reconciliação; precisam de teste de upgrade a partir do esquema de produção real (0003) antes de qualquer migração remota.
- Ambiente de validação efêmero em `/tmp`; certificado local expira 2027-01-19.
- Safari/Android com CA local e `nip.io` não validados.
- Chunk > 500 kB e Firefox E2E sem cobertura autenticada.
- `CURRENT_STATE` aponta commits que mudaram.

## 7. Riscos de segurança

- **Atualização 2026-12-21 (PR #7):** `wrangler` 4.176.1, `@cloudflare/vitest-plugin` 1.13.1, `cross-spawn` 7.1.2 → **0 críticas, 0 altas, 8 moderadas** (só dev/build; `--omit=dev` = 0). Restam `drizzle-kit`/`@esbuild-kit`/`esbuild` e `vite-plugin-pwa`/`workbox-build`/`glob`/`minimatch`; o fix do npm é downgrade, não aplicado.
- **npm audit original (13: 8 moderadas / 4 altas / 1 crítica), reproduzido:** diretas `wrangler`, `@cloudflare/vitest-plugin`, `drizzle-kit`, `vite-plugin-pwa`; transitivas `miniflare`, `ws`, `cross-spawn` (**crítica**, fix sem major), `esbuild`/`@esbuild-kit/*`, `glob`, `minimatch`, `workbox-build`. **Todas são de desenvolvimento/build:** `npm audit --omit=dev` retorna 0. Correções sugeridas: `wrangler@4.176.1` e `@cloudflare/vitest-plugin@1.13.1` (resolvem as altas); `drizzle-kit` e `vite-plugin-pwa` exigem major e precisam de análise de compatibilidade. O auditor propõe "fix" que na verdade rebaixa `drizzle-kit`/`vite-plugin-pwa`: **não aplicar `--force`**.
- Fase 4 aumenta a superfície (OIDC, tickets, aprovação móvel, e-mail). Falhas fechadas e testadas por integração, mas nunca contra Google/Brevo reais. `pos_vid` é vínculo auxiliar, não prova de identidade.
- Sessões antigas não têm dispositivo confiável: é preciso registrar um com reautenticação.
- Secrets `GOOGLE_*`/`BREVO_*` ainda não existem; não devem ir ao Git.
- Segredos de teste e token local `physical-local-setup-token` aparecem em docs: aceitável (só teste), mas não reutilizar.

## 8. Dependências externas

Cloudflare (conta, D1, Worker, `workers.dev`); GitHub (PRs); Google Cloud (OAuth client e redirect URI); Brevo (opcional, 300 e-mails/dia, sujeito a aprovação; **a única via de e-mail gratuita avaliada**, sem ela os fluxos de e-mail ficam em `503`); celular Android do proprietário (validação física); Node 24.

## 9. Próximas ações ordenadas por impacto

1. **[FEITO em 2026-12-21, exceto E2E]** **Estabilizar:** num worktree limpo e Node 24 (instalação local de Node, não o do sistema), rodar format/lint/typecheck/test/integration/build/backup:drill na ponta `feat/d2-phase-4` e confirmar a contagem real de testes. Criar branch de alinhamento e abrir PRs em cadeia (um por fase) para revisão do proprietário. Preservar o checkout atual sem alterá-lo.
2. **[FEITO — PR #7; moderadas restantes pendentes]** **Segurança de dependências:** atualizar `wrangler` e `@cloudflare/vitest-plugin` (menor, minor); avaliar `drizzle-kit`/`vite-plugin-pwa` separadamente com testes. Meta: crítica e altas zeradas.
3. **Decisão do proprietário:** (a) manter/aceitar o Google OIDC da fase 4 como caminho, ou congelá-lo, mantendo apenas passkeys + recuperação para o uso diário; (b) provedor de e-mail (Brevo vs. não oferecer login móvel por e-mail).
4. **Tornar o sistema utilizável:** concluir Entrega 2 — planejamento diário/semanal, revisões e **exportação pela UI**. Esta é a prioridade de produto: o proprietário deve conseguir usar em produção com passkeys sem depender da fase 4.
5. **Validação física:** recriar o ambiente local (persistente fora de `/tmp`), concluir B–I; tratar a falha do Android híbrido; só então declarar a Entrega 1 validada.
6. **Produção (com autorização):** verificação somente leitura do Worker/D1, plano de migração 0003→último com backup/restore, deploy dry-run. Nada disso sem aprovação específica.
7. Atualizar `CURRENT_STATE`/`KNOWN_ISSUES`/`RELEASE_READINESS`.
8. Direção visual: apresentar 2–3 alternativas com referências antes de implementar; não atrasar o item 4.

## 10. Critérios de aceitação das próximas etapas

| Etapa | Aceita quando |
|---|---|
| 1 Estabilização | Suíte completa verde em Node 24 num clone limpo do SHA de cada branch; relatório `DELIVERY_*` com SHAs remotos conferidos; PRs abertos; checkout original intocado. |
| 2 Dependências | `npm audit` sem crítica/alta (ou exceção documentada); testes, build e `backup:drill` verdes; sem `--force`; lockfile revisado. |
| 3 Decisão auth | Resposta registrada em ADR; se Google ficar, plano de credenciais fora do Git e do deploy autorizado. |
| 4 Entrega 2 | Ciclo diário **e semanal** executável ponta a ponta; exportação acionável na UI com restauração testada; estados vazios/erros; E2E; persistência após reload. |
| 5 Validação física | Etapas B–I registradas com dispositivo/navegador reais; falhas documentadas; nenhum teste simulado declarado como físico. |
| 6 Produção | Autorização explícita por operação; backup restaurável antes de migrar; verificação pós-deploy read-only. |

## Próximo passo imediato

Sua revisão dos PRs #8→#17 e #7; decisão sobre o login Google (F4, #17). Em paralelo, sem depender de você: rodar E2E em Node 24 e iniciar a Entrega 2 (planejamento semanal, exportação na UI) em branch própria a partir da ponta da pilha.

## Limitações desta inspeção

Não consultei Cloudflare. Os resultados de testes da fase 4 e do PR #7 foram reproduzidos por mim em Node 24; os das demais fases são os dos relatórios. Os 10 códigos de recuperação e o token de teste citados são de ambiente descartável.
