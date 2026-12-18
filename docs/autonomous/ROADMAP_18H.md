# Roadmap 18h — Autonomous Sessions

## Status
**Não implementado / não comprovado.** D30 adiciona lock, relatórios, snapshots, limites e recuperação de interrupção de processo; isso é pré-requisito, não prova de 18h.

## Requisitos para alegar suporte 18h
1. Checkpoints periódicos e por transição crítica.
2. Lockfile robusto com recuperação segura (parcialmente implementado).
3. Retomada após queda de processo, reboot e queda de energia (processo: parcial/testado; reboot/energia: não comprovado).
4. Limites de modelo/custo com modelos free e fallback local.
5. Watchdog de progresso (sem diffs/testes repetidos sem avanço).
6. Pausas programadas e janela de operação.
7. Rotação de logs/relatórios e limite de tamanho de estado.
8. Relatório de sessão com métricas: missões, falhas, retries, tempo, bloqueios.
9. Testes de caos controlados (kill -9, timeout, falha de comando, disco cheio simulado onde seguro).
10. Aprovação humana para ampliar escopo além de missões locais seguras.

## Critério de prova
- Execução controlada em ambiente isolado com evidência de checkpoints, retomada e zero operações remotas.
- Não declarar suporte 18h sem teste real de longa duração.