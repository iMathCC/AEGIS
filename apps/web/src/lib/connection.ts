/** Endereço oficial (Cloudflare Workers). É também o `RP_ID` das passkeys: não pode mudar. */
export const OFFICIAL_HOST = 'personal-os.imathscc.workers.dev';

/**
 * Explica por que o app não iniciou, em linguagem simples. Função pura: o estado do
 * navegador entra como parâmetro para ser testável.
 */
export function connectionHint({ online, host }: { online: boolean; host: string }): string {
  if (!online) {
    return 'Sem conexão com a internet. Verifique o Wi-Fi ou os dados móveis e tente novamente.';
  }
  if (host !== OFFICIAL_HOST) {
    return `Este app abriu em "${host}", que não é o endereço oficial. O AEGIS roda na nuvem e não depende do seu computador: abra https://${OFFICIAL_HOST} no navegador e instale o app por lá.`;
  }
  return 'O servidor não respondeu. O AEGIS roda na nuvem e não depende do seu computador; tente novamente em instantes.';
}
