# Project Brain — Personal OS

## Visão e propósito
Personal OS é um sistema pessoal local-first para organizar estudos, objetivos, projetos, tarefas, inteligência, desempenho e adaptação estratégica. O sistema deve ser útil de verdade, auditável, seguro e sem custo recorrente.

## Estado real (snapshot 2026-11-27)
- **D1-D27:** implementadas e validadas em suítes locais anteriores.
- **D28/D31:** gap crítico de adaptação fechado. D34 adicionou C05 duplo clique determinístico E2E (1 POST, 1 decisão). E2E suite: 14 passed, 1 failed (`auth.spec.ts`, não relacionado ao D34), 3 skipped.
- **D29:** base autônoma implementada; ciclo real controlado OpenCode comprovado (D29-DEMO-001).
- **D30/D31:** hardening implementado (lock, snapshots git, relatórios por missão, recovery de interrupção, limites de sessão, CLI ampliada, safety reforçado, `resolve-interrupted`). Comprovado por testes autonomous e SIGKILL CLI recovery em repo descartável. **Não comprovado:** reboot real/power loss, sessões autônomas 2h/18h. Safety Guard não é sandbox.
- **D32:** integração de produto entregue (dashboard integrado, evidências, planejamento vs execução inicial, recomendações/alertas). Evidência: `docs/quality/DELIVERY_32_ACCEPTANCE_EVIDENCE.md`.
- **D33:** inteligência operacional/longitudinal inicial, E2E dashboard visual, correção `fetchHealth` raw/envelope, retestes D31, fault injection 429/500/timeout. Evidência: `docs/quality/DELIVERY_33_ACCEPTANCE_EVIDENCE.md`.
- **D34:** planejamento vs execução como DTO oficial do servidor (`planning-execution-v1`), longitudinal mínimo no dashboard reaproveitando `performance`, feedback humano mínimo agregado (`humanFeedback`, sem execução automática), dashboard E2E independente, C05 determinístico, helper fault injection reutilizável. Evidência: `docs/quality/DELIVERY_34_ACCEPTANCE_EVIDENCE.md`.

## Arquitetura atual
- Monólito modular: `apps/web`, `apps/api`, `packages/domain`, `packages/shared`, `packages/db`, `packages/autonomous`.
- API é única porta de acesso a dados. Frontend não acessa D1/R2 diretamente.
- Autenticação local com passkeys/WebAuthn, sessões, CSRF.
- Dados sintéticos locais para testes; sem produção remota.

## Restrições invioláveis
- Custo recorrente R$ 0. Cloudflare Free apenas.
- Sem deploy/push/commit/PR/migrations remotas/secrets/DNS/billing.
- Sem operações destrutivas no Git. Preservar alterações preexistentes.
- Sem dados reais/credenciais de produção.
- Um agente modificador por vez.
- Não inventar comandos/capacidades OpenCode.

## Próximas missões
1. Investigar/corrigir `apps/web/e2e/auth.spec.ts` (recovery codes heading não visível) — flake/regressão não causada por D34.
2. Ampliar planejamento-vs-execução com metas/compromissos explícitos por domínio quando modelo suportar; manter DTO servidor como fonte única.
3. Evoluir longitudinal com comparações por domínio adicionais apenas com evidência suficiente; sem gap-fill/zero/projeção sem base.
4. Evoluir feedback humano para ciclo decisão→reavaliação com resultado observado explícito (sem execução automática).
5. Provar recuperação após reboot real/power loss em ambiente controlado antes de sessão longa.
6. Somente depois considerar sessão experimental longa (>=2h controlada), sem alegar 18h.

## Referências
- `docs/PRODUCT_SPEC.md`, `docs/ARCHITECTURE.md`, `docs/DATA_MODEL.md`, `docs/API_CONTRACTS.md`, `docs/SECURITY.md`, `docs/ROADMAP.md`
- `docs/autonomous/*`