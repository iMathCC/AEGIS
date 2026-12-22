const CAPTURE_FORM = 'form[aria-label="Registrar tarefa rápida"]';

/**
 * Leva o foco ao campo de captura rápida do Hoje. O formulário só existe depois que a
 * tela carrega os dados; por isso tenta por até ~3 s antes de desistir (sem erro).
 */
export function focusQuickCapture(maxMs = 3000): void {
  const started = Date.now();
  const attempt = () => {
    const input = document.querySelector<HTMLInputElement>(`${CAPTURE_FORM} input`);
    if (input !== null) {
      input.scrollIntoView({ block: 'center' });
      input.focus();
      return;
    }
    if (Date.now() - started < maxMs) window.setTimeout(attempt, 100);
  };
  attempt();
}
