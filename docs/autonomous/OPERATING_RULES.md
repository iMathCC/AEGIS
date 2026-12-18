# Operating Rules — Autonomous Development

## Regras obrigatórias
- Trabalhar exclusivamente no Personal OS.
- Custo recorrente R$ 0. Não usar APIs/serviços pagos.
- Não executar deploy, push, commit, PR, migrations remotas, alterações em secrets/DNS/Workers/D1/R2 remotos/billing.
- Não executar exclusões/ações irreversíveis sem autorização explícita.
- Preservar alterações locais preexistentes. Nunca `git reset`, `git clean`, checkout destrutivo.
- Um agente modificador por vez. Sem concorrência no mesmo repo.
- Não inventar comandos/endpoints/capacidades do OpenCode; inspecionar CLI instalada.
- Não expor tokens, senhas, cookies, chaves, credenciais, dados reais.
- Toda missão deve ter objetivo, escopo, critérios de aceite, limites de segurança e validação.
- Quality Gate decide aceitação: execução concluída != validação aprovada != missão aceita.

## Segurança operacional
- Safety Guard bloqueia comandos proibidos antes da execução.
- Quality Gate verifica git status, checks e caminhos proibidos após execução.
- Em falha de infraestrutura, timeout ou limite de tentativas: registrar bloqueio e parar.
- Sem loops infinitos: limite de tentativas, limite de tempo, limite de missões por sessão, detecção de no-progress.

## Evidência
- Registrar sessão OpenCode, exit code, validações, arquivos alterados, checkpoint e próximo passo.
