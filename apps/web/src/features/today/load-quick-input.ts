/**
 * A validação das capturas só é baixada quando alguém começa a preencher: a tela inicial abre
 * sem ela. Chame também no foco do formulário, para já estar pronta no envio.
 */
export async function loadQuickInput() {
  try {
    return await import('./quick-input');
  } catch {
    throw new Error(
      'Não foi possível validar o registro. Confira a conexão e tente de novo; o que você digitou continua aqui.',
    );
  }
}

/** Adianta o carregamento; uma falha aqui só aparece no envio. */
export function warmQuickInput(): void {
  void loadQuickInput().catch(() => undefined);
}
