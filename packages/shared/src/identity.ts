import { z } from 'zod';
import { sessionDtoSchema, successSchema, userDtoSchema } from './auth';

export const deviceTypeSchema = z.enum(['desktop', 'mobile']);
export type DeviceType = z.infer<typeof deviceTypeSchema>;

export const googleStartRequestSchema = z
  .object({
    mode: z.enum(['login', 'link']).default('login'),
    deviceType: deviceTypeSchema.default('desktop'),
  })
  .strict();

export const googleCompleteRequestSchema = z.object({}).strict();

export const approvalPollRequestSchema = z
  .object({
    requestId: z.string().min(8).max(128),
    pollToken: z.string().min(32).max(512),
  })
  .strict();

export const approvalApproveRequestSchema = z
  .object({
    userCode: z.string().regex(/^\d{6}$/, 'Código de comparação inválido.'),
  })
  .strict();

export const approvalRejectRequestSchema = z.object({}).strict();

export const deviceRegisterRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    confirm: z.literal(true),
  })
  .strict();

export const emailVerifyRequestSchema = z
  .object({
    challengeId: z.string().min(8).max(128),
    code: z.string().regex(/^\d{6}$/, 'Código inválido.'),
    trustDevice: z.boolean().default(false),
  })
  .strict();

export const emailResendRequestSchema = z
  .object({
    challengeId: z.string().min(8).max(128),
  })
  .strict();

export const googleIdentityDtoSchema = z.object({
  provider: z.literal('google'),
  email: z.string(),
  linkedAt: z.string(),
  lastLoginAt: z.string().nullable(),
});

export const trustedDeviceDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  userAgent: z.string(),
  trustedAt: z.string(),
  lastSeenAt: z.string(),
  current: z.boolean(),
});

export const mobileApprovalDtoSchema = z.object({
  id: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'consumed', 'expired']),
  userCode: z.string().length(6),
  requestingDevice: z.string(),
  requestingIpHashPrefix: z.string().nullable(),
  createdAt: z.string(),
  expiresAt: z.string(),
});

export const googleStartResponseSchema = successSchema(
  z.object({
    authorizationUrl: z.string().url(),
    expiresAt: z.string(),
  }),
);

export const googleCompleteResponseSchema = successSchema(
  z.object({
    status: z.enum([
      'authenticated',
      'approval_required',
      'email_required',
      'link_required',
      'activation_required',
    ]),
    user: userDtoSchema.optional(),
    session: sessionDtoSchema.optional(),
    approval: z
      .object({
        requestId: z.string(),
        pollToken: z.string(),
        userCode: z.string().length(6),
        expiresAt: z.string(),
        approvalUrl: z.string(),
      })
      .optional(),
    email: z
      .object({
        challengeId: z.string(),
        email: z.string(),
        expiresAt: z.string(),
        delivery: z.literal('sent'),
      })
      .optional(),
    googleEmail: z.string().optional(),
  }),
);

export const approvalPollResponseSchema = successSchema(
  z.object({
    status: z.enum(['pending', 'approved', 'rejected', 'consumed', 'expired']),
    user: userDtoSchema.optional(),
    session: sessionDtoSchema.optional(),
  }),
);

export const mobileApprovalListResponseSchema = successSchema(z.array(mobileApprovalDtoSchema));

export const googleIdentitiesResponseSchema = successSchema(
  z.object({ google: googleIdentityDtoSchema.nullable() }),
);

export const trustedDevicesResponseSchema = successSchema(z.array(trustedDeviceDtoSchema));

export const emailResendResponseSchema = successSchema(
  z.object({ challengeId: z.string(), expiresAt: z.string(), delivery: z.literal('sent') }),
);

export type GoogleStartRequest = z.infer<typeof googleStartRequestSchema>;
export type GoogleCompleteResponse = z.infer<typeof googleCompleteResponseSchema>['data'];
export type ApprovalPollResponse = z.infer<typeof approvalPollResponseSchema>['data'];
export type TrustedDeviceDto = z.infer<typeof trustedDeviceDtoSchema>;
export type MobileApprovalDto = z.infer<typeof mobileApprovalDtoSchema>;
