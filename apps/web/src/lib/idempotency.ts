export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/**
 * Reutiliza a chave da mesma tentativa de confirmação. Uma nova chave só é
 * gerada quando o rascunho muda ou quando a operação terminou; assim uma falha
 * de rede repetida não transforma um envio já aceito em uma segunda gravação.
 */
export function idempotencyKeyFor(
  existing: string | null,
  generate: () => string = newIdempotencyKey,
): string {
  return existing === null ? generate() : existing;
}

/** Tentativas sem resposta definitiva: conteúdo da requisição → chave usada. Só em memória. */
const unsettled = new Map<string, string>();

/** Chave para este conteúdo: a da tentativa ainda sem resposta ou, se não houver, a proposta. */
export function keyForAttempt(content: string, proposed: string): string {
  const key = idempotencyKeyFor(unsettled.get(content) ?? null, () => proposed);
  unsettled.set(content, key);
  return key;
}

/** O servidor respondeu de forma definitiva: o próximo envio igual é uma operação nova. */
export function settleAttempt(content: string): void {
  unsettled.delete(content);
}
