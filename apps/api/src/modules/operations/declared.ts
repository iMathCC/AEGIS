import { auditStatement, type Database } from '@personal-os/db';
import { localDateFor, validationError } from '@personal-os/domain';
import type { MutatingRequest } from '../../lib/route-helpers';

/** Contexto dos serviços de dados declarados pelo proprietário (hábitos, metas, revisões). */
export interface DeclaredContext {
  db: Database;
  requestId: string;
  subject: string;
  ipHash: string | null;
  now: string;
  timezone: string;
}

/** Data local da conta no instante da requisição; nunca o fuso do servidor. */
export function todayFor(ctx: DeclaredContext): string {
  const ms = Date.parse(ctx.now);
  if (Number.isNaN(ms)) throw validationError('Instante da requisição inválido.');
  return localDateFor(ms, ctx.timezone);
}

export function operationBase(ctx: DeclaredContext, request: MutatingRequest) {
  return {
    db: ctx.db,
    subject: ctx.subject,
    method: request.method,
    path: request.path,
    query: request.query,
    clientKey: request.clientKey,
    rawBody: request.rawBody,
    now: ctx.now,
  };
}

export function userAudit(
  ctx: DeclaredContext,
  entityType: string,
  entityId: string,
  action: 'create' | 'update' | 'delete',
  after: object,
  before?: object,
) {
  return auditStatement({
    entityType,
    entityId,
    action,
    actorType: 'user',
    actorId: ctx.subject,
    ...(before === undefined ? {} : { beforeJson: JSON.stringify(before) }),
    afterJson: JSON.stringify(after),
    requestId: ctx.requestId,
    ipHash: ctx.ipHash,
  });
}
