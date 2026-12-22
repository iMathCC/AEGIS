import { HTTPException } from 'hono/http-exception';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env';

export const MAX_BODY_BYTES = 16 * 1024;

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Lê o stream com contador e aborta ao passar do limite (sem bufferizar o excedente). */
async function readLimitedBody(request: Request): Promise<string> {
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HTTPException(413, { message: 'Corpo da requisição muito grande.' });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Lê o corpo uma única vez e o guarda no contexto. Além do `Content-Length`
 * (que o cliente pode omitir), medimos o corpo efetivo antes de qualquer parsing.
 */
export const bodyLimit = createMiddleware<AppEnv>(async (c, next) => {
  if (!MUTATIONS.has(c.req.method)) {
    await next();
    return;
  }

  const declaredLength = Number(c.req.header('Content-Length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new HTTPException(413, { message: 'Corpo da requisição muito grande.' });
  }

  c.set('rawBody', await readLimitedBody(c.req.raw));

  await next();
});
