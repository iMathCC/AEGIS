# Autonomous Architecture

## Objetivo
Fornecer infraestrutura local segura e verificável para executar missões de desenvolvimento do Personal OS com OpenCode, uma missão por vez, com lock, checkpoints, relatórios e recuperação.

## Componentes (D30)
- **CLI (`cli.ts`)**: status/queue/history/report/lock/recover-lock/recover/run-next/start/pause/resume/stop; flags de limites.
- **Orchestrator (`orchestrator.ts`)**: ciclo de execução, lock, limites de sessão, checkpoints, recuperação, integração de snapshots e relatórios.
- **Lock (`lock.ts`)**: lockfile atômico com PID/session/horário/estado/hostname; detecção órfão/corrompido; recuperação explícita.
- **Mission Planner (`planner.ts`)**: seleciona missão elegível por prioridade/dependências/estado; exclui interrompidas.
- **OpenCode Adapter (`opencode-adapter.ts`)**: `opencode run --format json --auto`, captura sessionID/model/exit/timeout/custo quando informado.
- **Git Snapshot (`git-snapshot.ts`)**: captura `git status --porcelain`, diff antes/depois, classifica preexistente/mudança da missão/inesperada.
- **Quality Gate (`quality-gate.ts`)**: executa validações, aplica scope guard e caminhos proibidos.
- **Report (`report.ts`)**: relatório JSON por missão com sanitização/truncamento.
- **State Manager (`state.ts`)**: JSON atômico em `.autonomous/state.json`.
- **Safety Guard (`safety.ts`)**: padrões de comando/caminho proibidos e limites documentados.

## Fluxo
1. Recuperação segura de estado (se necessário).
2. Aquisição de lock exclusivo.
3. Seleção de missão elegível.
4. Snapshot Git antes.
5. Execução (OpenCode ou comando local seguro).
6. Snapshot Git depois + Quality Gate + classificação de escopo.
7. Relatório por missão.
8. Checkpoint estado.
9. Liberação de lock.

## Limites
- Sem concorrência.
- Sem operações remotas.
- Não é sandbox completa.
- 18h não comprovado.