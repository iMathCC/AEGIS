import { dependencyUnavailable } from '@personal-os/domain';
import type { Env } from '../../../env';

export interface LoginCodeMessage {
  to: string;
  code: string;
  expiresMinutes: number;
}

export interface EmailDelivery {
  readonly provider: 'disabled' | 'brevo';
  readonly configured: boolean;
  sendLoginCode(message: LoginCodeMessage): Promise<void>;
}

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function validSender(value: string | undefined): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * Entrega de códigos por e-mail. Sem provedor configurado, o fluxo falha
 * fechado e nenhum código é gerado, persistido ou exposto. O adaptador Brevo
 * usa o plano gratuito sem cartão (300 e-mails/dia), sujeito a aprovação da
 * conta e a mudanças futuras do provedor; não há fallback simulado.
 */
export function createEmailDelivery(env: Env): EmailDelivery {
  const provider = (env.EMAIL_PROVIDER ?? 'disabled').trim().toLowerCase();
  if (provider === 'brevo') {
    const apiKey = env.BREVO_API_KEY?.trim() ?? '';
    const from = env.EMAIL_FROM?.trim() ?? '';
    if (apiKey.length === 0 || !validSender(from)) {
      return { provider: 'brevo', configured: false, sendLoginCode: unavailable };
    }
    const senderName = env.EMAIL_FROM_NAME?.trim() || 'Personal OS';
    return {
      provider: 'brevo',
      configured: true,
      async sendLoginCode(message: LoginCodeMessage): Promise<void> {
        const response = await fetch(BREVO_ENDPOINT, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'api-key': apiKey,
          },
          body: JSON.stringify({
            sender: { name: senderName, email: from },
            to: [{ email: message.to }],
            subject: 'Personal OS — código de acesso',
            textContent: `Seu código de acesso ao Personal OS é ${message.code}. Ele expira em ${message.expiresMinutes} minutos e só pode ser usado uma vez. Se você não solicitou, ignore este e-mail.`,
            htmlContent: `<p>Seu código de acesso ao Personal OS é <strong>${message.code}</strong>.</p><p>Ele expira em ${message.expiresMinutes} minutos e só pode ser usado uma vez. Se você não solicitou, ignore este e-mail.</p>`,
          }),
        });
        if (!response.ok) {
          throw dependencyUnavailable('Não foi possível enviar o código por e-mail.');
        }
      },
    };
  }
  return { provider: 'disabled', configured: false, sendLoginCode: unavailable };
}

async function unavailable(): Promise<void> {
  throw dependencyUnavailable(
    'Envio de e-mail indisponível: configure um provedor gratuito antes de usar o código por e-mail.',
  );
}

export function emailDeliveryAvailable(env: Env): boolean {
  return createEmailDelivery(env).configured;
}
