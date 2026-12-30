import { z } from 'zod';

/** Escopos do conector. Finanças, saúde, carreira e exportação nunca são expostos. */
export const CONNECTOR_SCOPES = ['aegis:read', 'aegis:write'] as const;
export type ConnectorScope = (typeof CONNECTOR_SCOPES)[number];

/** Pedido de autorização, como o cliente o envia na URL de consentimento. */
export const connectorAuthorizationSchema = z
  .object({
    response_type: z.literal('code'),
    client_id: z.string().min(1).max(200),
    redirect_uri: z.string().min(1).max(500),
    code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    code_challenge_method: z.literal('S256'),
    state: z.string().max(2000).optional(),
    resource: z.string().max(500).optional(),
    /** Desmarcado na tela: o Claude só consulta. */
    allowWrite: z.boolean(),
  })
  .strict();
export type ConnectorAuthorization = z.infer<typeof connectorAuthorizationSchema>;

export const connectorGrantDtoSchema = z.object({
  id: z.string(),
  clientName: z.string(),
  canWrite: z.boolean(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
});
export type ConnectorGrantDto = z.infer<typeof connectorGrantDtoSchema>;

export const connectorStatusDtoSchema = z.object({
  enabled: z.boolean(),
  /** Endereço a colar no Claude; nulo com o conector desligado. */
  url: z.string().nullable(),
  grants: z.array(connectorGrantDtoSchema),
});
export type ConnectorStatusDto = z.infer<typeof connectorStatusDtoSchema>;
