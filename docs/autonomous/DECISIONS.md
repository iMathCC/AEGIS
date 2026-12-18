# Decisions — Autonomous

## Aceitas nesta entrega
- **D29-001 (proposta/aceita localmente nesta sessão):** Adapter OpenCode usa CLI `opencode run --format json --auto` com timeout externo, captura de sessionID/eventos e sem assumir endpoints inexistentes.
- **D29-002:** Estado persistido em JSON local atômico (`.autonomous/state.json`), fora do Git.
- **D29-003:** Safety Guard e Quality Gate aplicados no orquestrador, não apenas no prompt.
- **D29-004:** Missões executadas uma por vez; sem concorrência no mesmo repositório.
- **D29-005:** Modelo para demonstração: free model já disponível no OpenCode (`opencode/big-pickle` ou equivalente free), custo R$ 0.

## Pendentes
- Definir política de retenção/rotação de logs autônomos.
- Definir se missões poderão editar arquivos do repo automaticamente em fases futuras (hoje: permitido apenas com quality gate e safety guard).
- Definir UI/painel web futuro (não nesta entrega).
