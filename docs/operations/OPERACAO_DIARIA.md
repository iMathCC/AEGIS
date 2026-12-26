# Operação do dia a dia e emergências

Para quem usa o AEGIS todos os dias. Custo de tudo aqui: R$ 0. Endereço de produção: `https://personal-os.imathscc.workers.dev`.

## 1. Rotina

| Quando | O que fazer | Como |
|---|---|---|
| A cada 30 dias | Exportar um backup | Configurações → Exportar dados (JSON). O Hoje avisa quando passar de 30 dias neste aparelho. Guarde o arquivo fora do celular (contém dados pessoais). |
| A cada 30 dias | Revisar dependências | Revisar os PRs do Dependabot (semanais, agrupados) (CI e E2E precisam passar) e rodar `npm audit`. |
| A cada 3 meses | Testar o acesso de emergência | Conferir que os códigos de recuperação estão guardados e que há pelo menos 2 passkeys cadastradas (computador e celular) em Configurações. |
| Antes de cada migration remota | Backup completo | `npm run backup:d1 -- --mode remote --allow-remote --pre-migration --config apps/api/wrangler.production.toml --out <pasta>` e anotar o bookmark do Time Travel. |

A produção é verificada de fora a cada 6 horas pelo workflow `Verificação de saúde da produção` (GitHub Actions). Se ele falhar, chega um e-mail do GitHub; abra a aba Actions do repositório para ver qual passo falhou. O GitHub desativa agendamentos de repositórios sem atividade por 60 dias: se o repositório ficar parado, rode o workflow manualmente (`Run workflow`) para reativar.

## 2. Perdi o acesso

1. **Perdi um aparelho, mas tenho outro com passkey:** entre pelo outro, abra Configurações, remova a passkey perdida (isso desconecta os outros aparelhos) e cadastre uma nova passkey.
2. **Perdi todas as passkeys:** use um **código de recuperação** na tela de entrada (cada código vale uma vez). Ele permite cadastrar uma nova passkey; depois gere novos códigos em Configurações e guarde-os fora dos aparelhos.
3. **Perdi passkeys e códigos:** não há atalho (por desenho, sem senha e sem e-mail). Nunca recrie a conta: isso apagaria o vínculo com seus dados. Reúna os dois itens de segurança (aparelho antigo, gerenciador de senhas, impressão dos códigos) antes de qualquer outra ação.
4. **Nunca mude** o endereço `workers.dev`, o `RP_ID` ou a origem: as passkeys são ligadas a eles e deixariam de funcionar.

## 3. O app está com problema

1. Abra o endereço no navegador. Se a página carrega mas a API falha, o health indica: `/api/v1/health` deve devolver `status: ok` e `db: ok`.
2. Veja a aba Actions → `Verificação de saúde da produção` para a hora em que começou.
3. Painel da Cloudflare (conta gratuita) → Workers → `personal-os` → Logs/Observabilidade: procure erros de D1, limites ou exceções.
4. **Limites do plano gratuito** (Workers: 100 mil requisições/dia; D1: 5 milhões de leituras e 100 mil escritas por dia, 5 GB). O uso de uma pessoa fica muito abaixo, mas se chegar a um limite o app responde erro e volta a funcionar no dia seguinte. Nada é perdido.
5. **Último deploy causou o problema → voltar versão** (mantém os dados; é seguro com migrations aditivas):
   ```bash
   cd apps/api
   npx wrangler versions list --config wrangler.production.toml
   npx wrangler rollback <version-id-anterior> --config wrangler.production.toml
   ```
   As versões anteriores de cada deploy estão em `docs/operations/PRODUCTION_RELEASE_PLAN_D2.md`.

## 4. Preciso restaurar dados

- **Linha apagada ou errada por engano:** use as telas (registros são arquivados, não apagados; correções criam nova versão). Para finanças, o histórico fica no mesmo registro.
- **Banco inteiro com problema:** existem duas vias. (a) **Time Travel do D1** (poucos dias de retenção no plano gratuito): `wrangler d1 time-travel restore personal-os --bookmark=<id>` volta o banco inteiro a um instante e **descarta tudo o que foi gravado depois**; use só com decisão consciente. (b) **Backup lógico:** `npm run restore:d1 -- --from <pasta>`, apenas em banco vazio, com checksum verificado. Passo a passo e ensaio em [restore-drill.md](restore-drill.md).
- Restaurar **não** devolve sessões nem códigos de recuperação (política de segurança): depois do restore, o acesso é **só por passkey**. As passkeys estão no backup; os códigos de recuperação antigos deixam de valer. Entre com a passkey e gere códigos novos em Configurações.

## 5. Nunca fazer

- `git reset --hard`/`git clean` no checkout sem antes conferir o que está nele (há cópia em `~/Projects/personal-os-preservation/`).
- Alterar secrets, DNS, domínio, `RP_ID` ou origem sem decisão explícita.
- Apagar ou editar migrations já aplicadas (elas são imutáveis).
- Colar o `wrangler.production.toml` ou códigos de recuperação em lugar público (o repositório é público).
