# Delivery 2 / Fase 2.3 — Preparação e validação física controlada

- **Data da preparação:** 2026-12-20
- **Executor da preparação:** agente (OpenCode)
- **Status:** preparação técnica concluída; **Etapa A (física) concluída** no computador (passkey real criada e Cockpit autenticado); confiança TLS local corrigida e validada; **Etapas B–I pendentes**.
- **Escopo:** preparar ambiente isolado acessível por computador e celular na rede local, com HTTPS/WebAuthn/PWA, persistência, exportação/restauração e estratégia de atualização local da PWA; conduzir o usuário em etapas físicas graduais.
- **Fora de escopo:** novas funcionalidades, deploy, merge de PR, migrations remotas, escrita em produção, alteração de secrets/DNS/domínio/RP_ID/Origin de produção, validação física simulada.

## 1) Base, isolamento e preservação

| Artefato | Valor |
|---|---|
| Base obrigatória | `8903b6a675d57626dc57d490c1a6b854a8721954` (`docs(quality): registrar validação E2E da fase 2.2 do Cockpit`) |
| Branch | `quality/d2-phase-3-physical-validation` |
| Worktree | `/home/matheus/Projects/personal-os-worktrees/quality-d2-phase-2-3-physical-validation-20261220` |
| Checkout principal | `/home/matheus/Projects/personal-OS` — não alterado; alterações locais pré-existentes preservadas |
| Worktrees/branches anteriores | preservados, não removidos/reutilizados |
| Operações destrutivas | nenhuma em Git (`reset`, `clean`, force push, drop/purge); limpezas destrutivas ocorreram apenas dentro de `/tmp/opencode/d2p3-physical-env` (ambiente isolado descartável) |
| Produção | sem deploy, merge, migration remota, escrita em D1/R2 remoto, alteração de Workers, secrets, DNS, domínio, RP_ID ou Origin de produção |
| Dependências | nenhuma adicionada; `package-lock.json` inalterado |
| Custos | R$ 0 recorrentes; nenhum serviço pago; nenhum túnel ou serviço externo contratado |

O ambiente físico é exclusivamente local e isolado:

- Diretório: `/tmp/opencode/d2p3-physical-env` (não reutiliza `/tmp/opencode/browser-env` da Fase 2.2).
- D1 local em `/tmp/opencode/d2p3-physical-env/.wrangler/state`; nenhum recurso remoto é acessado pelo Worker.
- Estado inicial limpo verificado: `users=0`, `passkeys=0`, `tasks=0`, `areas=8` (apenas seed mínimo).
- Nenhuma alteração de código de aplicação, autenticação, schema, CSP ou contratos foi feita nesta fase.

## 2) Ambiente e arquitetura de teste

### 2.1 Endereço e HTTPS local

| Item | Valor |
|---|---|
| IP da LAN no momento da preparação | `192.168.1.72` |
| Hostname de teste | `192-168-1-72.nip.io` (resolução pública do wildcard `nip.io` para o IP privado da LAN; nenhum tráfego de aplicação sai da rede local) |
| URL no computador e no celular | `https://192-168-1-72.nip.io:8790` |
| RP_ID | `192-168-1-72.nip.io` |
| Origin permitida | `https://192-168-1-72.nip.io:8790` |
| RP_NAME | `Personal OS (validação física local)` |
| Token de setup local | `physical-local-setup-token` (exclusivamente de teste, fora de produção) |
| Portal de certificado (HTTP local) | `http://192.168.1.72:8791` (serve apenas página de instruções, `ca.crt` e `.mobileconfig`; nenhum dado da aplicação) |
| Certificados | `/tmp/opencode/d2p3-physical-env/certs/` — CA local própria + certificado do servidor com SAN `DNS:192-168-1-72.nip.io` e `IP:192.168.1.72`, validade de 30 dias |
| Config local | `/tmp/opencode/d2p3-physical-env/wrangler.physical.toml` (gerada a partir de `apps/api/wrangler.local.example.toml`) |
| Assets servidos | `/tmp/opencode/d2p3-physical-env/assets` (cópia local do build; permite trocar versões no teste de atualização) |
| D1 local | `/tmp/opencode/d2p3-physical-env/.wrangler/state` |

O hostname é derivado do IPv4 atual da LAN (`<ip-com-hifens>.nip.io`). Se o IP mudar, basta reexecutar `node scripts/prepare-physical-env.mjs --skip-build`: o **mesmo CA** é preservado (o celular continua confiando nele), enquanto certificado do servidor, config, `RP_ID`/`ORIGIN` e URL são atualizados. Passkeys já criadas ficam vinculadas ao hostname anterior e deixam de ser válidas no novo hostname; para a validação física, manter o mesmo IP durante toda a sequência.

O HTTPS é feito por certificado local gratuito, sem domínio ou certificado de produção e sem expor o Worker à internet. O celular precisa confiar no CA local (ver limitações e roteiro). Nenhum serviço de túnel, Tailscale Funnel, Cloudflare Tunnel ou recurso pago foi utilizado.

### 2.2 Worker + D1 local

- Worker real da worktree (`apps/api/src`) servido pelo Wrangler 4.166.0 em `0.0.0.0:8790` com HTTPS e assets da SPA.
- Migrations aplicadas do zero até `0014_black_thunderbolts.sql`; seed mínimo idempotente aplicado (`packages/db/src/seed.sql`).
- Reinício do Worker preserva o D1 local; apenas `node scripts/prepare-physical-env.mjs --reset` descarta o estado, de forma explícita.
- Nenhum bypass de autenticação foi adicionado. O autenticador virtual de testes não foi usado neste ambiente físico.

### 2.3 Scripts criados nesta fase

| Script / comando npm | Função |
|---|---|
| `scripts/prepare-physical-env.mjs` / `npm run physical:env` | Detecta o IP da LAN, gera CA/servidor, grava config local, copia o build, aplica migrations/seed, gera `.mobileconfig`, tenta confiar no CA local no NSS do usuário e grava `environment.json` em `/tmp/opencode/d2p3-physical-env` |
| `scripts/trust-local-ca.mjs` / `npm run physical:trust` | Confia no CA local no armazenamento NSS do usuário (`~/.pki/nssdb`) usado por Edge/Chromium no Linux; não altera o armazenamento do sistema nem desabilita TLS |
| `scripts/start-physical-env.mjs` / `npm run physical:start` | Inicia (ou reinicia com `--restart`) Worker + D1 em `0.0.0.0:8790` e o portal de certificado em `0.0.0.0:8791`; `--stop` encerra sem apagar dados |
| `scripts/open-physical-browser.mjs` / `npm run physical:open` | Abre a URL local em perfil dedicado do Edge/Chromium **sem flags de bypass TLS**, contando apenas com a confiança do CA local no NSS; não toca no perfil pessoal |
| `scripts/pwa-update-drill.mjs` / `npm run physical:update:prepare` | Gera duas versões locais (`v1` e `v2`) em `/tmp/opencode/d2p3-physical-env/versions`; `activate <v1\|v2>` troca os assets locais |
| `apps/api` / scripts de backup existentes | `scripts/backup-d1.mjs` e `scripts/restore-d1.mjs` operando no config local isolado |

`open-physical-browser.mjs` abre o navegador num perfil dedicado (`/tmp/opencode/d2p3-physical-env/edge-profile`) **sem nenhuma flag de bypass ou pinning TLS**. O certificado local é validado normalmente contra o CA local confiado no NSS do usuário (ver seção 4.2). No celular, a confiança é feita instalando o CA local entregue pelo portal.

## 3) Dispositivos e navegadores efetivamente utilizados

| Dispositivo / navegador | Uso nesta preparação | Status |
|---|---|---|
| Host Linux (computador de desenvolvimento) | Verificações técnicas automatizadas de HTTPS, headers, manifest, service worker, D1 local, backup/restauracao e atualização PWA; **Etapa A física** executada pelo usuário | Executado (técnico + físico) |
| Chromium 159.0.8154.6 (Playwright, headless) | Navegação técnica com CA local confiado (`--use-system-ca`/NSS), contexto seguro, `PublicKeyCredential`, manifest, SW, cache, prompt de atualização v1→v2 | Executado (técnico automatizado; **não é teste físico**) |
| Microsoft Edge 159.0.4402.70 (instalado no host) | **Usado pelo usuário**: perfil dedicado, passkey real criada, Cockpit autenticado; reaberto sem flag de bypass TLS | Executado (físico/manual — Etapa A concluída) |
| Mozilla Firefox 159 (instalado no host) | Disponível; não utilizado nesta fase | Pendente/não utilizado |
| Celular físico do usuário | Modelo/navegador ainda não informado; acesso e confiança no CA local ainda não executados | Pendente (físico) |
| Produção | Nenhum acesso, deploy ou alteração | Fora de escopo; não alterada |

**Etapa A física executada com sucesso pelo usuário:** passkey real criada no Microsoft Edge (perfil dedicado) e Cockpit aberto autenticado. As demais etapas físicas continuam não executadas.

## 4) Verificações técnicas executadas (automatizadas, não físicas)

| Verificação | Como | Resultado |
|---|---|---|
| Preparação do ambiente | `node scripts/prepare-physical-env.mjs --skip-build` | PASSOU — CA, certificado com SAN do hostname/IP, config local, assets, migrations `0000`–`0014`, seed, `environment.json` |
| HTTPS pelo hostname | `curl --cacert ca.crt https://192-168-1-72.nip.io:8790/api/v1/health` | PASSOU — HTTP 200 |
| HTTPS pelo IP da LAN | `curl --cacert ca.crt https://192.168.1.72:8790/api/v1/health` | PASSOU — HTTP 200 (SAN do IP válido) |
| Portal de certificado | `curl` em `/`, `/ca.crt`, `/personal-os-local-ca.mobileconfig`, `/health` | PASSOU — HTTP 200; tipos de conteúdo corretos; `.mobileconfig` validado com `plistlib` (`Configuration` + 1 payload `com.apple.security.root`) |
| Contexto seguro + WebAuthn no navegador | Chromium headless usando o CA local confiado no NSS do usuário, sem `ignoreHTTPSErrors` e sem pinning SPKI | PASSOU — `isSecureContext=true`, `PublicKeyCredential` disponível, página carregou HTTP 200 com certificado validado normalmente |
| RP_ID/Origin do WebAuthn | `POST /api/v1/auth/login/options` no ambiente físico | PASSOU — resposta `options.rpId = 192-168-1-72.nip.io`; Origin exigida `https://192-168-1-72.nip.io:8790` |
| Persistência após reinício | Criado challenge via login/options; Worker parado e reiniciado; consulta ao D1 local | PASSOU — challenge permaneceu no D1 (`auth_challenges=1`) e health respondeu 200 após reinício |
| Manifest PWA | `fetch('/manifest.webmanifest')` no navegador | PASSOU — HTTP 200, `name=Personal OS`, `display=standalone`, 3 ícones |
| Service worker | Registro no navegador e `fetch('/sw.js')` | PASSOU — SW ativado, `Cache-Control: no-store...`, cache apenas `workbox-precache-v2-...` (nenhuma URL `/api/` em cache) |
| Atualização local da PWA (v1→v2) | Duas versões locais geradas por `pwa-update-drill.mjs`; Worker reiniciado entre versões; navegador headless | PASSOU tecnicamente — prompt “Uma nova versão está pronta” apareceu e “Atualizar” aplicou a v2 (meta de variante v2 presente). Ambiente restaurado para v1 em seguida |
| Exportação e restauração | `backup-d1.mjs` no config local, wipe do estado isolado, migrations e `restore-d1.mjs` | PASSOU após correção do bug abaixo — 46 tabelas, 13 linhas, 13/13 triggers, 0 violações de FK, checksum de ida e volta igual, nenhuma tabela excluída restaurada |
| Estado final limpo | Consulta direta ao D1 local | PASSOU — `users=0`, `passkeys=0`, `tasks=0`, `areas=8`; assets em v1 |

Observação: durante a navegação técnica houve erro 401 esperado no console por `GET /auth/me` sem sessão; não é falha de aplicação.

### 4.1 Bug encontrado e corrigido — allowlist de backup incompleta

- **Encontrado em:** execução real de `scripts/backup-d1.mjs` contra o banco local migrado até `0014`.
- **Sintoma:** `Allowlist incompleto: ... tabelas desconhecidas no banco: recovery_code_rotations` — a exportação falhava antes de gerar o backup.
- **Causa:** a migration `0014_black_thunderbolts.sql` criou `recovery_code_rotations` (hashes de códigos de recuperação e rotações pendentes), mas a tabela não constava em `BACKUP_TABLES` nem em `EXCLUDED_TABLES`.
- **Correção mínima:** `scripts/lib/d1-ops.mjs` passou a classificar `recovery_code_rotations` em `EXCLUDED_TABLES` (é material sensível/efêmero de autenticação, como `recovery_codes`, `recovery_tokens` e `sessions`; não deve ir para backup lógico).
- **Documentação:** listas de exclusão atualizadas em `docs/operations/BACKUP_AND_RECOVERY.md` e `docs/operations/restore-drill.md`.
- **Regressão:** backup + restauração completos executados novamente no ambiente isolado após a correção, com verificação de checksum, contagens, triggers e FKs aprovada.

### 4.2 Incidente e correção — aviso de flag TLS não suportada no Edge

- **Sintoma:** após a Etapa A, o Edge exibia “You're using an unsupported command-line flag: `--ignore-certificate-errors-spki-list=…`”.
- **Causa raiz:** `scripts/open-physical-browser.mjs` iniciava o perfil dedicado com `--ignore-certificate-errors-spki-list=<SPKI do certificado local>`; a flag existe para pinning e não substitui confiança de CA. A versão atual do Edge a sinaliza como não suportada e o aviso aparecia em toda sessão.
- **Diagnóstico do certificado:** `openssl x509` confirmou CN/SAN `192-168-1-72.nip.io`, SAN adicional `IP:192.168.1.72`, emissor igual ao CA local, validade até **2027-01-19**; `openssl verify -CAfile ca.crt` retornou `OK`. O aviso **não** era erro de certificado, e sim da flag.
- **Correção adotada (gratuita e sem bypass global de TLS):** instalar a CA local no armazenamento NSS do usuário (`~/.pki/nssdb`), que é a fonte de confiança usada por Edge/Chromium no Linux. Feito via `certutil -A -d sql:$HOME/.pki/nssdb -t "C,,"`, sem `sudo`, sem alterar a confiança do sistema e sem tocar no certificado ou no servidor. `trust anchor --store` não foi usado porque falhou com “no configured writable location”.
- **Preservação da passkey:** CA e certificado do servidor **não foram substituídos**; `RP_ID=192-168-1-72.nip.io` e `Origin=https://192-168-1-72.nip.io:8790` permanecem idênticos, então a credencial WebAuthn existente continua válida.
- **Mudanças de código:** criado `scripts/trust-local-ca.mjs` (idempotente, com detecção de `certutil`); `prepare-physical-env.mjs` passou a tentar confiar no CA e a não calcular mais SPKI; `open-physical-browser.mjs` deixou de passar a flag; adicionado script npm `physical:trust`.
- **Verificação sem bypass:** Edge e Chromium headless abriram `https://192-168-1-72.nip.io:8790` sem flags de TLS, com `isSecureContext=true`, `PublicKeyCredential` disponível e `/api/v1/health` 200. O Edge real foi fechado e reaberto no mesmo perfil sem a flag; o Worker registrou `GET /api/v1/auth/me` 200, confirmando que a **sessão foi preservada**.
- **Pendente de confirmação física:** o usuário ainda precisa confirmar visualmente que o aviso desapareceu e executar o ciclo logout/login com a passkey existente (Etapa B).

## 5) Roteiro físico (Etapa A concluída; B–I pendentes)

A **Etapa A foi executada fisicamente pelo usuário e concluída**; as etapas B–I seguem pendentes. Cada etapa é apresentada **uma por vez**, com resultado esperado e aguardo do relato antes de avançar. Em caso de falha, a sequência para, o comportamento é registrado, investiga-se a causa e repete-se apenas a etapa afetada, preservando dados e credenciais.

### Etapa A — Computador: abrir ambiente e criar passkey real

- **Preparado:** ambiente ativo, navegador dedicado disponível, URL `https://192-168-1-72.nip.io:8790`, token local `physical-local-setup-token`.
- **Ações previstas:** abrir a URL no perfil dedicado; clicar em **Primeiro acesso**; informar token, nome de exibição de teste identificável (ex.: `Teste Físico`), fuso e nome da passkey; criar passkey real usando o autenticador físico disponível no computador (biometria/segurança do dispositivo, chave de segurança ou fluxo híbrido oferecido pelo navegador); guardar os 10 códigos de recuperação exibidos uma única vez e confirmar; entrar no Cockpit.
- **Resultado obtido:** passkey real criada no Microsoft Edge (perfil dedicado); 10 códigos de recuperação exibidos; Cockpit aberto autenticado, sem dados fictícios. D1 local confirmou `users=1`, `passkeys=1`, `sessions=1`.
- **Incidente:** aviso do Edge sobre `--ignore-certificate-errors-spki-list`; causa, correção e evidências na seção 4.2. RP_ID/Origin e passkey preservados.
- **Status:** **CONCLUÍDA (físico)** — aguardando apenas a confirmação visual do aviso removido e o ciclo logout/login da Etapa B.

### Etapa B — Computador: sair, entrar novamente e verificar sessão/persistência

- **Ações previstas:** clicar em **Encerrar sessão**; confirmar retorno à tela de login; entrar com a passkey real; recarregar a página.
- **Resultado esperado:** login real por passkey funciona; sessão persiste após reload; `Set-Cookie` de sessão permanece `HttpOnly`, `Secure`, `SameSite=Lax` no armazenamento do navegador; nenhuma credencial em `localStorage`.
- **Status:** **PENDENTE.**

### Etapa C — Computador: recuperação sem invalidar a credencial principal

- **Preparado:** códigos de recuperação exibidos no setup; UI **Recuperar acesso** existente; a recuperação encerra todas as sessões e cadastra uma **nova** passkey, sem remover a passkey principal existente.
- **Ações previstas:** sair; usar **Recuperar acesso** com um código de recuperação; cadastrar uma segunda passkey de teste (ex.: nome `Passkey recuperação`); confirmar login normal e verificar em **Configurações** que a passkey principal continua listada.
- **Resultado esperado:** código consumido uma única vez; sessões anteriores encerradas; nova passkey listada; passkey principal preservada; login funciona com a passkey principal.
- **Status:** **PENDENTE.**

### Etapa D — Celular: confiar no CA local e abrir o ambiente

- **Preparado:** portal `http://192.168.1.72:8791` (mesma rede Wi-Fi), com `.mobileconfig` para iPhone/iPad e `ca.crt` para Android/outros.
- **Ações previstas:** no celular conectado à mesma rede, abrir o portal; iPhone: instalar perfil e habilitar confiança total em **Ajustes → Geral → Sobre → Ajustes de Confiança de Certificados**; Android: instalar certificado CA em **Configurações → Segurança → Criptografia e credenciais → Instalar certificado → Certificado CA**; abrir `https://192-168-1-72.nip.io:8790` sem aviso de certificado.
- **Resultado esperado:** página de login do Personal OS abre em HTTPS confiável no celular, mesmo ambiente e mesmo RP_ID.
- **Status:** **PENDENTE.** (Modelo/SO do celular a confirmar com o usuário; se o aparelho/navegador rejeitar o CA local para WebAuthn, registrar a falha e avaliar alternativa local sem produção.)

### Etapa E — Celular/computador: autenticação entre dispositivos

- **Ações previstas:** usar a passkey real criada no computador para autenticar no fluxo oferecido pelo navegador (ex.: passkey no próprio dispositivo, QR/híbrido entre computador e celular conforme o navegador oferecer); se necessário para criar passkey no celular, usar uma recuperação ou adicionar passkey pelas **Configurações** com reautenticação, mantendo a credencial principal; confirmar acesso à mesma conta e aos mesmos dados de teste.
- **Resultado esperado:** autenticação funciona com passkey real entre computador e celular; a mesma conta e os mesmos registros aparecem nos dois dispositivos.
- **Status:** **PENDENTE.**

### Etapa F — PWA no celular

- **Ações previstas:** instalar a aplicação (Android/Chrome: prompt **Instalar** ou menu **Instalar aplicativo**; iPhone/Safari: **Compartilhar → Adicionar à Tela de Início**); abrir em modo standalone; navegar pelo Cockpit; fechar e reabrir; ativar modo avião/offline e abrir o app; tentar uma operação que dependa do servidor.
- **Resultado esperado:** app abre em standalone; shell precarregado abre offline exibindo **Não foi possível iniciar** + **Tentar novamente**, sem apresentar dados privados desatualizados ou operações como concluídas; ao voltar online, **Tentar novamente** restaura os dados reais; nenhuma escrita offline é confirmada falsamente.
- **Status:** **PENDENTE.**

### Etapa G — Ciclo diário real (dados de teste identificáveis)

- **Ações previstas:** no celular e/ou computador, criar tarefa com título identificável (ex.: `[TESTE FÍSICO] Revisar fluxo diário`); iniciá-la; concluí-la; criar observação vinculada à tarefa; consultar **Observações** e histórico; abrir **Encerrar o dia / Revisão diária** e registrar reflexão; recarregar e confirmar persistência; conferir sincronização entre dispositivos.
- **Resultado esperado:** todas as etapas persistem no D1 local e aparecem nos dois dispositivos; vínculo observação→tarefa concluída funciona; revisão diária salva rascunho local; nenhum dado real é usado.
- **Status:** **PENDENTE.**

### Etapa H — Exportação e recuperação dos dados de teste

- **Preparado:** `scripts/backup-d1.mjs` e `scripts/restore-d1.mjs` operando no ambiente isolado; backup exclui sessões, challenges, rate limits, códigos/tokens/rotações de recuperação e chaves de idempotência; preserva dados de domínio, auditoria e credenciais públicas de passkey.
- **Ações previstas:** após o ciclo diário, gerar backup local em `/tmp/opencode/d2p3-physical-env/backups/`; validar `manifest.json`/checksum; opcionalmente executar drill de restauração em banco vazio isolado; confirmar que os dados de teste aparecem após restauração e que é necessário autenticar novamente com passkey/código de recuperação.
- **Resultado esperado:** backup íntegro, restauração verificada, dados de teste recuperados, nenhuma tabela sensível restaurada, nenhum dado de produção envolvido.
- **Status:** **PENDENTE** para os dados criados fisicamente (o mecanismo já foi verificado tecnicamente com o seed mínimo).

### Etapa I — Atualização da PWA sem produção

- **Preparado:** `scripts/pwa-update-drill.mjs prepare` gera `v1` (build atual) e `v2` (build com meta tag de variante no `index.html`, restaurada ao final); `activate v2` + `start-physical-env --restart` troca a versão servida no mesmo URL, sem deploy.
- **Ações previstas:** com a PWA instalada no celular (ou aberta no computador), manter a v1 aberta; ativar a v2 e reiniciar o Worker local; atualizar/recarregar; observar o aviso **Uma nova versão está pronta** com botões **Agora não** / **Atualizar**; escolher **Atualizar** e confirmar que a nova versão carrega.
- **Resultado esperado:** aviso de atualização aparece sem interrupção silenciosa; somente após confirmação a nova versão é aplicada; nenhum deploy ou publicação em produção.
- **Status:** **PENDENTE** em dispositivo físico (o fluxo v1→v2 já foi verificado tecnicamente em Chromium headless; ambiente restaurado para v1).

## 6) Limitações conhecidas e decisões da preparação

- **CA local no celular:** WebAuthn exige contexto seguro e certificado confiável. O certificado é emitido por CA local; o celular precisa instalar e confiar explicitamente nessa CA. A aceitação desse CA por Safari/iOS e Chrome/Android para WebAuthn ainda não foi validada fisicamente nesta fase; se houver rejeição, a sequência será interrompida para investigar uma alternativa local gratuita, sem usar domínio/certificado de produção e sem expor o serviço desnecessariamente à internet.
- **Resolução pelo `nip.io`:** depende de DNS público apenas para resolver o hostname para o IP privado da LAN; o tráfego da aplicação permanece na rede local. O celular e o computador precisam estar na mesma rede e com resolução DNS funcionando.
- **Mudança de IP:** altera hostname/RP_ID e invalida passkeys já criadas para o hostname anterior; o CA local é preservado. Manter o IP durante a validação.
- **Passkey no computador Linux:** a disponibilidade de autenticador de plataforma depende do navegador/SO/chave de segurança; o fluxo híbrido com celular pode ser oferecido pelo navegador. Nada será simulado via CDP/autenticador virtual nesta fase.
- **PWA/offline:** somente leitura do shell; nenhuma resposta de API é cacheada; não há escrita offline nem sincronização em background; operações dependentes do servidor falham explicitamente offline.
- **Exportação:** não existe botão de exportação na UI; a exportação/recuperação é feita pelos scripts de backup/restauração documentados, restritos ao ambiente local.
- **Atualização PWA:** o teste usa duas versões locais servidas pelo Worker local; a troca exige reiniciar o Worker local para recarregar os assets. Não simula publicação em produção.
- **Validade:** certificados locais têm validade de 30 dias; o ambiente em `/tmp` é descartável e não é versionado.
- **Sem produção:** nenhum domínio, certificado, secret, RP_ID, Origin, DNS ou recurso de produção foi alterado.

## 7) Testes e verificações da preparação

| Verificação | Resultado |
|---|---|
| `npm ci` (worktree nova) | PASS — 13 vulnerabilidades auditadas, inalteradas; nenhuma dependência adicionada |
| `npm run format:check` | PASS |
| `npm run lint` | PASS |
| `npm run typecheck` | PASS (api, web, db, domain, shared) |
| `npm run test -w @personal-os/domain` | PASS — 12 arquivos / 159 testes |
| `npm run test -w @personal-os/web` | PASS — 21 arquivos / 110 testes |
| `npm run test -w @personal-os/api` | PASS — 44 arquivos / 258 testes |
| **Total unit/integração** | **PASS — 84 arquivos / 558 testes, 0 falhas** |
| `npm run build` | PASS — Vite + PWA (15 entradas em precache; aviso pré-existente de chunk > 500 kB) |
| Verificações técnicas do ambiente físico local | PASS — ver seção 4 |
| Confiança TLS local pós-correção | PASS — CA local no NSS do usuário; Edge/Chromium sem flag; `/api/v1/auth/me` 200 e sessão preservada (ver seção 4.2) |
| E2E Playwright desta fase | Não reexecutado nesta fase (nenhum código de aplicação foi alterado); a base E2E validada é a da Fase 2.2 |
| Validação física em dispositivo | **Etapa A concluída** (passkey real + Cockpit); Etapas B–I **PENDENTES** |

## 8) Distinção entre níveis de validação

| Nível | O que foi feito nesta fase | O que ainda falta |
|---|---|---|
| Teste automatizado (unitário/integração) | 84 arquivos / 558 testes PASS | — |
| Teste técnico automatizado em navegador headless | HTTPS com CA local confiado (sem pin/flag), contexto seguro, WebAuthn API, manifest/SW, PWA v1→v2, persistência D1, backup/restauração | Não substitui dispositivo físico |
| Teste manual em navegador | Etapa A executada fisicamente no Edge (perfil dedicado) com passkey real e Cockpit autenticado | Executar Etapas B–C no computador |
| Teste físico em dispositivo | **Nenhum** | Executar Etapas D–I no celular/computador reais |
| Teste em produção | **Nenhum** — produção não alterada | Fora do escopo desta fase |

## 9) Critério de conclusão e pendências físicas

A preparação técnica está concluída e a **Etapa A física foi executada com sucesso** (passkey real no Edge e Cockpit autenticado, com confiança TLS local corrigida). A **Fase 2.3 só poderá ser declarada concluída após o usuário executar as etapas físicas restantes nos dispositivos reais e os resultados forem registrados neste relatório**.

Pendências físicas abertas:

- [x] Etapa A — criar passkey real no computador. *(concluída fisicamente; confirmação visual do aviso TLS pendente na Etapa B)*
- [ ] Etapa B — sair e entrar novamente; verificar sessão/persistência.
- [ ] Etapa C — recuperação com código, preservando a passkey principal.
- [ ] Etapa D — celular confiar no CA local e abrir o ambiente.
- [ ] Etapa E — autenticação entre computador e celular com passkey real.
- [ ] Etapa F — instalar e abrir PWA em standalone; comportamento offline.
- [ ] Etapa G — ciclo diário real com dados de teste e sincronização.
- [ ] Etapa H — exportação e recuperação dos dados de teste.
- [ ] Etapa I — atualização local da PWA v1→v2 em dispositivo físico.

## 10) Declaração de produção

Declaro que, nesta preparação da Fase 2.3:

- **Nenhum deploy foi realizado.**
- **Nenhuma migration remota foi executada.**
- **Nenhum dado de produção foi lido, escrito, alterado ou apagado.**
- **Nenhum secret, DNS, domínio, RP_ID ou Origin de produção foi alterado.**
- **Nenhum merge de PR foi feito.**
- **Nenhum serviço pago foi contratado ou utilizado.**
- **O checkout principal e as worktrees anteriores foram preservados.**
- **Nenhum bypass global de TLS foi introduzido.** A flag `--ignore-certificate-errors-spki-list` foi **removida**; a confiança é feita apenas pelo CA local no NSS do usuário.
- **A validação física ainda não foi declarada concluída.**
