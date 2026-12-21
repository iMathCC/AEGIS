# Validação física (Etapas A–H) — resultados

- **Data:** 2026-12-21 · **Executor físico:** proprietário (relato próprio); **condução e verificações técnicas:** agente
- **Ambiente:** local isolado e durável (`~/.local/share/personal-os/physical-env`, `docs/operations/physical-validation-env.md`), `https://192-168-1-72.nip.io:8790`, código da branch `chore/d2-physical-env-durable-20261221` (F6: plano semanal + exportação; **sem** login Google). D1 local de teste; **produção não tocada**.
- **Dispositivos:** computador Linux com Microsoft Edge (perfil dedicado) e **um celular Android** (modelo e navegador não registrados pelo proprietário; Chrome presumido). iOS/Safari **não** testado.
- **Natureza das evidências:** resultados das Etapas A–G são **relatos do proprietário** (sem captura de tela anexada); a Etapa H foi **executada e verificada pelo agente** com saída reproduzível.

| Etapa | Resultado | Observações |
|---|---|---|
| A — conta e passkey no computador | **Aprovada** | Edge ofereceu QR (autenticador híbrido); passkey criada **no celular**. 10 códigos de recuperação exibidos e guardados. |
| B — sair/entrar/recarregar | **Aprovada** | Login computador+celular por QR/híbrido funcionou; sessão persistiu ao recarregar. Cookies HttpOnly/Secure não foram inspecionados manualmente nesta rodada. |
| C — recuperação | **Aprovada** | Código aceito; nova passkey cadastrada; passkey principal preservada. Reuso do mesmo código recusado e contagem de códigos restantes: não detalhados no relato. |
| D — celular confia no CA e abre o ambiente | **Aprovada** | CA instalado no Android; tela de login abre em HTTPS sem aviso. |
| E — login direto no celular e dados compartilhados | **Aprovada** | Mesma conta e mesmos dados nos dois aparelhos. |
| F — PWA e offline | **Aprovada com ressalva** | Offline mostra "Não foi possível iniciar" (esperado, sem dados privados); "Tentar novamente" offline mantém o erro; online volta ao normal. **Modo standalone (sem barra do navegador) não confirmado.** |
| G — ciclo diário e semanal | **Aprovada** | Tarefa, conclusão, observação vinculada, plano semanal (Cockpit mostra), progresso e persistência. Reflexão diária é local ao aparelho, por design. |
| H — backup e restauração | **Aprovada (agente)** | Ver abaixo. |
| I — atualização da PWA (v1→v2) | **Aprovada** | v1 instalada e aberta no celular; v2 ativada no Worker local; o aviso "nova versão pronta" apareceu e a atualização aplicou corretamente (relato do proprietário). Não registrado de forma explícita: o comportamento ao tocar em "Agora não" (app não se atualizar sozinho). Ambiente restaurado para v1. |

## Etapa H — evidência
- Backup do D1 local: 48 tabelas, 90 linhas, `data.sql` SHA-256 `1ac3aea8…395f17`; sessões, códigos e tokens de recuperação **excluídos por política**.
- Restauração num D1 **vazio e separado** (migrações 0000–0015, sem seed — o restore recusa destino não vazio, fail-closed confirmado): 48 tabelas restauradas, 0 violações de FK, 13/13 triggers, checksum de ida e volta igual, nenhuma tabela sensível restaurada, `audit_log` 43 e `passkeys` 2.
- Dados de domínio idênticos ao original (1 usuário, 4 tarefas, 1 observação, 1 plano com 2 itens). Esperado: restaurado tem 0 sessões e 0 códigos de recuperação; **após restaurar é preciso entrar com passkey** (acesso ao sistema restaurado por passkey não foi exercitado em navegador).
- O ambiente original continuou íntegro e no ar (health 200). Artefatos em `physical-env/backups/` (contêm dados de teste).

## Limitações e riscos
- Um único celular Android e um único navegador no computador; sem iOS.
- Sem inspeção manual dos atributos de cookie e sem capturas de tela.
- O ambiente usa certificado de CA local e `nip.io`: não representa o hostname de produção; passkeys de produção (`workers.dev`) são outras credenciais.
- A F4 (login Google/QR do Personal OS) **não** foi validada fisicamente.
- A Entrega 1 pode ser considerada fisicamente validada para o fluxo de passkeys no ambiente local (Etapas A–I), pendentes o aceite do proprietário e as ressalvas acima (standalone, iOS, "Agora não", acesso por passkey após restaurar).
