# Autonomous Safety

## Objetivo
Impedir que o orquestrador execute ações remotas, destrutivas ou fora de escopo, mantendo operação local com custo R$ 0.

## Controles implementados (D30)
- **Lock/exclusão mútua**: lockfile com PID, sessionId, horário, estado, hostname; aquisição atômica (`wx`); bloqueio de segunda instância; detecção de órfão/corrompido; recuperação explícita; sem remoção automática de PID ativo.
- **Safety Guard por padrões**: bloqueia comandos remotos/destrutivos (`git push/reset/clean`, `wrangler deploy/publish/secret/remote`, `npm publish`, `ssh/scp`, cloud CLIs, etc.).
- **Proteção de credenciais (best-effort)**: padrões para leitura/cópia de `.env`, `.dev.vars`, chaves, secrets/credentials; não garante isolamento completo.
- **Scope guard**: missão com `scope` declarado tem alterações fora do escopo bloqueadas pelo Quality Gate.
- **Quality Gate**: git snapshot antes/depois, diff missão vs preexistente, validações declaradas, caminhos proibidos.
- **Limites**: max tentativas, timeout missão, max missões/sessão, max minutos sessão, max falhas consecutivas, max no-progress, intervalo, auto-pause.
- **Relatórios sanitizados**: redação de padrões comuns de segredo/token; truncamento; sem dump completo de saída sensível.

## Ações proibidas
- Deploy/publicação/push/commit/PR.
- Migrações remotas, D1/R2/Workers/DNS/secrets/billing remotos.
- Exclusões irreversíveis, git reset/clean/checkout destrutivo.
- Exposição de segredos/credenciais/dados reais.

## Limitações conhecidas (não alegar sandbox)
- Safety Guard é baseado em padrões e validação de diffs; **não é sandbox completa**.
- Comandos executam com permissões do usuário local.
- Encadeamentos/indireções complexas podem escapar de regex; mitigação é best-effort.
- Não há isolamento de kernel/namespace/seccomp.
- Sessões longas (18h) não comprovadas.
- Recuperação SIGKILL CLI comprovada em repo descartável (D31); recuperação após reboot real/power loss **NOT TESTED** (não simular como real).
- Resolução de missão interrompida requer decisão explícita (`resolve-interrupted`) com revalidação; nunca auto-reexecutar missão incerta.