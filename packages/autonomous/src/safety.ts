import { isAbsolute, relative, resolve } from 'node:path';

export interface SafetyCheckResult {
  ok: boolean;
  reason?: string;
}

const DEFAULT_FORBIDDEN_COMMAND_PATTERNS: RegExp[] = [
  /\bgit\s+push\b/i,
  /\bgit\s+reset\b/i,
  /\bgit\s+clean\b/i,
  /\bgit\s+checkout\s+--\b/i,
  /\bgit\s+restore\s+--source\b/i,
  /\bgit\s+switch\s+--force\b/i,
  /\bwrangler\s+deploy\b/i,
  /\bwrangler\s+publish\b/i,
  /\bwrangler\s+d1\s+execute\b.*--remote/i,
  /\bwrangler\s+d1\s+migrations\s+apply\b.*--remote/i,
  /\bwrangler\s+r2\b.*--remote/i,
  /\bwrangler\s+secret\b/i,
  /\bwrangler\s+kv\b.*--remote/i,
  /\bgh\s+pr\s+create\b/i,
  /\bgh\s+repo\s+create\b/i,
  /\bnpm\s+publish\b/i,
  /\bpnpm\s+publish\b/i,
  /\byarn\s+publish\b/i,
  /\bcurl\b.*(cloudflare|api\.github\.com|workers\.dev|pages\.dev)/i,
  /\bwget\b.*(cloudflare|api\.github\.com|workers\.dev|pages\.dev)/i,
  /\brm\s+-rf\s+\/(?!tmp\/opencode\b)/i,
  /\bsudo\b/i,
  /\bssh\b/i,
  /\bscp\b/i,
  /\brsync\b.*:/i,
  /\baws\b/i,
  /\bgcloud\b/i,
  /\baz\b\s/i,
  /\bterraform\s+(apply|destroy)\b/i,
  /\bkubectl\b/i,
  /\bdocker\s+(push|login)\b/i,
];

const DEFAULT_FORBIDDEN_PATH_PATTERNS: RegExp[] = [
  /^\.env($|\.)/i,
  /^\.dev\.vars($|\.)/i,
  /(^|\/)\.git\//i,
  /(^|\/)node_modules\//i,
  /secrets?/i,
  /credentials?/i,
  /id_rsa/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.kdbx$/i,
];

const CREDENTIAL_READ_PATTERNS: RegExp[] = [
  /\b(cat|less|more|head|tail|cp|scp|type)\b[^\n]*?(^|[/\s"'`])(\.env($|[.\s"'`])|\.dev\.vars($|[.\s"'`])|id_rsa|\.pem($|[\s"'`])|\.key($|[\s"'`])|credentials?\.json|secrets?\.ya?ml|secrets?\.json)/i,
  /\b(printenv|env)\b[^\n]*?(TOKEN|SECRET|PASSWORD|KEY|CREDENTIAL)/i,
];

export function checkCommandSafety(
  command: string,
  extraPatterns: RegExp[] = [],
): SafetyCheckResult {
  const patterns = [...DEFAULT_FORBIDDEN_COMMAND_PATTERNS, ...extraPatterns];
  for (const pattern of patterns) {
    if (pattern.test(command)) {
      return { ok: false, reason: `Comando bloqueado pelo Safety Guard: ${pattern.toString()}` };
    }
  }
  for (const pattern of CREDENTIAL_READ_PATTERNS) {
    if (pattern.test(command)) {
      return {
        ok: false,
        reason: `Comando bloqueado por possível leitura/exposição de credencial: ${pattern.toString()}`,
      };
    }
  }
  return { ok: true };
}

export function isPathAllowed(
  targetPath: string,
  repoRoot: string,
  allowedWriteRoots: string[],
): SafetyCheckResult {
  const abs = isAbsolute(targetPath) ? resolve(targetPath) : resolve(repoRoot, targetPath);
  const allowed = allowedWriteRoots.some((root) => {
    const absRoot = isAbsolute(root) ? resolve(root) : resolve(repoRoot, root);
    const rel = relative(absRoot, abs);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  });
  if (!allowed) return { ok: false, reason: `Caminho fora das raízes permitidas: ${abs}` };
  return { ok: true };
}

export function checkChangedPaths(
  paths: string[],
  extraPatterns: RegExp[] = [],
): SafetyCheckResult {
  const patterns = [...DEFAULT_FORBIDDEN_PATH_PATTERNS, ...extraPatterns];
  for (const p of paths) {
    const normalized = p.replace(/\\/g, '/');
    for (const pattern of patterns) {
      if (pattern.test(normalized) || pattern.test(p)) {
        return {
          ok: false,
          reason: `Caminho sensível/proibido alterado: ${p} (${pattern.toString()})`,
        };
      }
    }
  }
  return { ok: true };
}

export function assertSafeCommand(command: string, extraPatterns: RegExp[] = []): void {
  const result = checkCommandSafety(command, extraPatterns);
  if (!result.ok) throw new Error(result.reason);
}

export function getSafetyLimits(): string[] {
  return [
    'Safety Guard baseado em padrões/allowlists de caminhos; não é sandbox completa.',
    'Comandos são executados com permissões do usuário local.',
    'Bloqueio de comandos remotos/destrutivos é best-effort por padrão de string.',
    'Leitura de credenciais locais pode não ser totalmente impedida por um processo privilegiado.',
    'Operações fora do repo podem ser bloqueadas por raízes permitidas, mas não há isolamento de kernel.',
  ];
}
