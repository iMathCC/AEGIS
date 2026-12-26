# Ambiente local de validação física (durável)

Substitui o uso de `/tmp/opencode/d2p3-physical-env` (perdido ao reiniciar). **Local de teste, nunca produção.**

| Item | Valor |
|---|---|
| Diretório | `~/.local/share/personal-os/physical-env` (`PHYSICAL_ENV_DIR` sobrescreve; `XDG_DATA_HOME` respeitado) |
| Conteúdo | D1 local (`.wrangler/state`), CA e certificados (`certs/`), config, assets, backups, perfil do Edge |
| Ferramentas | `~/.local/share/personal-os/tools/root/usr/bin/certutil` (extraído do pacote Ubuntu `libnss3-tools` com `dpkg -x`, sem root) |
| URL | `https://<ip-da-lan-com-hifens>.nip.io:8790` (exemplo: `https://192-0-2-10.nip.io:8790`); portal do CA em `http://<ip>:8791` |

## Comandos
```bash
npm run physical:env              # prepara (gera CA se faltar, build, migrations, seed, confia no CA no NSS)
npm run physical:env -- --reset   # descarta SOMENTE o D1 local (conta/passkey de teste); preserva o CA
npm run physical:start | physical:stop   # o D1 é preservado entre execuções
npm run physical:open             # abre o Edge em perfil dedicado, sem flags de bypass TLS
```

## Cuidados
- O Worker serve o código **do checkout onde `physical:env` foi executado** (links simbólicos para `apps/api/src`, `migrations` e a cópia do build). Para validar outro branch, rode `physical:env` nele (sem `--reset` mantém conta e CA; migrations novas são aplicadas).
- Se o IP da LAN mudar, o hostname/`RP_ID` muda e as passkeys criadas deixam de valer; o CA é mantido (o celular continua confiando).
- O certificado do servidor vale 30 dias; renove com `physical:env`.
- Faça cópia de `physical-env/` antes de qualquer `--reset` se a conta de teste importar. Contém chave privada do CA **de teste**: não compartilhe nem commite.
- Não use este ambiente para dados reais.
