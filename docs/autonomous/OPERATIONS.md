# Autonomous Operations

## Pré-requisitos
- Node 24 compatível.
- OpenCode instalado e autenticado localmente com modelo free disponível (ex.: `opencode/big-pickle`).
- Repositório Personal OS.

## Comandos CLI
Executar a partir da raiz do repo:

```bash
export PATH=/home/matheus/.local/share/node-v24.22.3-linux-x64/bin:$PATH
node --experimental-strip-types packages/autonomous/src/cli.ts status --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts queue --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts history --repo . --limit 20
node --experimental-strip-types packages/autonomous/src/cli.ts report --repo . --mission D29-DEMO-001 --attempt 1
node --experimental-strip-types packages/autonomous/src/cli.ts lock --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts recover-lock --repo .        # órfão/inválido
node --experimental-strip-types packages/autonomous/src/cli.ts recover-lock --repo . --force # explícito/perigoso
node --experimental-strip-types packages/autonomous/src/cli.ts recover --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts resolve-interrupted --repo . --mission D31-SIGKILL-CLI --decision revalidate --notes "..." --check "inspecionar state" --evidence "report/snapshot"
node --experimental-strip-types packages/autonomous/src/cli.ts resolve-interrupted --repo . --mission D31-SIGKILL-CLI --decision resume --notes "..." --check "revalidado" --evidence "ok"
node --experimental-strip-types packages/autonomous/src/cli.ts resolve-interrupted --repo . --mission D31-SIGKILL-CLI --decision abandon --notes "..."
node --experimental-strip-types packages/autonomous/src/cli.ts run-next --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts start --repo . --max-missions 5 --max-minutes 30
node --experimental-strip-types packages/autonomous/src/cli.ts pause --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts resume --repo .
node --experimental-strip-types packages/autonomous/src/cli.ts stop --repo .
```

## Flags de sessão/limites
- `--max-missions N`: máximo de missões por sessão.
- `--max-minutes N`: tempo máximo da sessão.
- `--max-mission-minutes N`: timeout por missão.
- `--max-attempts N`: tentativas por missão.
- `--max-no-progress N`: limite de no-progress consecutivo.
- `--max-failures N`: limite de falhas consecutivas.
- `--mission-interval-ms N`: intervalo entre missões.
- `--auto-pause-on-failure`: pausa/bloqueia após falha.

## Arquivos de estado
- Estado: `.autonomous/state.json`
- Lock: `.autonomous/orchestrator.lock`
- Log: `.autonomous/orchestrator.log`
- Relatórios por missão: `.autonomous/reports/*.json`
- Missões: `docs/autonomous/missions.json`

## Recuperação
- `recover`: se estado estiver `running`, marca missão como `interrupted`, limpa currentMission, incrementa no-progress e **não reenfileira automaticamente**.
- `recover-lock`: remove apenas lock órfão/inválido por padrão; lock com PID ativo não é removido sem `--force`.
- `resolve-interrupted`: decisão explícita para missão interrompida. `revalidate`/`resume` exigem `--notes` e ao menos `--check` ou `--evidence`; `resume` remove da lista interrompida e torna elegível novamente (sem autoexecução); `abandon` bloqueia a missão; todas as decisões são persistidas em `interruptedResolutions` no state.
- Após interrupção, revalidar estado do repo/relatório/snapshots/arquivos/testes/critérios antes de retomar. Não assumir conclusão.

## Limitações
- Não faz deploy/push/commit/PR/migração remota.
- Uma instância modificadora por repo (lock).
- SIGKILL CLI recovery comprovado em ambiente descartável (D31); reboot real/power loss **NOT TESTED**.
- Custo/consumo do OpenCode pode ser "não informado" dependendo do evento/modelo; CLI exibe isso explicitamente.