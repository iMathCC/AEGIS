import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Local durável do ambiente de validação física (D1 local, CA, certificados,
 * backups, perfil do navegador). Fora de `/tmp` para sobreviver a reinícios:
 * a conta de teste e os códigos de recuperação não se perdem entre sessões.
 * Sobrescreva com `PHYSICAL_ENV_DIR`. Nunca contém dados de produção.
 */
const DATA_HOME = process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share');

export const PHYSICAL_BASE_DIR = join(DATA_HOME, 'personal-os');
export const ENV_DIR = process.env.PHYSICAL_ENV_DIR ?? join(PHYSICAL_BASE_DIR, 'physical-env');
/** Ferramentas auxiliares sem root (ex.: certutil extraído de .deb). */
export const TOOLS_DIR = join(PHYSICAL_BASE_DIR, 'tools');
