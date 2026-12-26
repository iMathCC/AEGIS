# AEGIS — acesso de qualquer lugar e disponibilidade (R$ 0)

## Resposta curta
**Sim, o AEGIS já funciona sem o seu computador.** A versão de produção roda na nuvem da Cloudflare (Workers + D1). Do celular, na universidade, no 4G/5G ou em qualquer Wi-Fi, basta abrir `https://personal-os.imathscc.workers.dev`. O computador pode estar desligado.

## Evidência (2026-12-22)
- O endereço resolve para IPs da Cloudflare (`2606:4700:…`), não para a rede local; o cabeçalho `server: cloudflare` e o `cf-ray` (ponto de presença GRU) confirmam que quem responde é o servidor da Cloudflare.
- `GET /api/v1/health` responde 200 com o banco ok, a partir da internet.
- O proprietário entrou pelo celular e pelo computador na produção (2026-12-22).
- O que dependia do computador era **só o ambiente de teste local** (`192-168-1-72.nip.io:8790`), usado nas validações físicas. Ele não é o app de uso diário. A mensagem de falha de inicialização agora explica isso quando o app é aberto em endereço não oficial.

## Por que continua R$ 0
| Recurso | Uso | Limite gratuito (conferir no painel) |
| --- | --- | --- |
| Workers (requisições) | dezenas a poucos milhares por dia de uso de uma pessoa | 100 mil/dia |
| D1 (linhas lidas/escritas) | leituras baixas; cada requisição autenticada faz 1 escrita de contador (rate limit) | 5 milhões de leituras e 100 mil escritas/dia; 5 GB |
| Domínio | `workers.dev` (sem domínio pago) | gratuito |

Estimativa: um dia intenso de uso (≈ 2.000 requisições) consome ≈ 2% das escritas diárias. Se algum limite for atingido, o sistema falha de forma segura (recusa, sem acesso indevido) e volta no dia seguinte (UTC). Os valores acima são os conhecidos do plano gratuito; **confirme no painel da Cloudflare**, pois a Cloudflare pode alterá-los.

## Para entrar de um aparelho novo (por exemplo, computador da universidade)
1. Abra o endereço oficial. Não use o ambiente de teste local.
2. **Passkey do celular:** na tela de login, escolha entrar com passkey; no computador, o navegador pode oferecer "usar um celular ou tablet" (QR/Bluetooth). Esse fluxo híbrido **não foi validado fisicamente neste projeto**; trate-o como opcional.
3. **Caminho seguro garantido:** use um **código de recuperação** para cadastrar uma passkey no aparelho novo. Guarde os códigos fora do computador de casa (gerenciador de senhas ou papel), pois são o seu acesso de emergência.
4. Em computador público ou compartilhado, encerre a sessão ao terminar (Configurações > Sessões também permite revogar).

## O que NÃO funciona sem internet (por decisão de privacidade)
A interface abre offline (cache do PWA), mas **os dados da API não são guardados no aparelho**: as respostas privadas não entram no cache. A exceção é o texto da reflexão diária, um rascunho que fica só no `localStorage` do navegador e é apagado ao sair ou quando a sessão expira. Sem internet o AEGIS mostra a tela, não as suas tarefas. Um modo offline de leitura é possível, mas exige decisão de produto (dados privados em cache no celular e proteção do aparelho) e fica fora deste PR.

## Riscos
- **Dependência da Cloudflare:** se a Cloudflare ficar indisponível, o app também fica. A exportação (Configurações > Exportar) e o backup local reduzem o impacto.
- **A URL é o `RP_ID` das passkeys:** mudar o endereço invalida as passkeys. Por isso o endereço `workers.dev` permanece.
- **Cota:** um ataque volumétrico poderia consumir as 100 mil requisições/dia do Worker (ver `docs/quality/SECURITY_AUDIT_20261222.md`).
