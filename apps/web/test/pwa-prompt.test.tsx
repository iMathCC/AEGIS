import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PwaPromptView } from '@/components/pwa/PwaPromptView';

const noop = () => undefined;

function render(props: { authenticated: boolean; updateAvailable: boolean; canInstall: boolean }) {
  return renderToStaticMarkup(
    <PwaPromptView
      {...props}
      updateDismissed={false}
      installDismissed={false}
      onInstall={noop}
      onUpdate={noop}
      onDismissUpdate={noop}
      onDismissInstall={noop}
    />,
  );
}

describe('avisos da PWA', () => {
  it('não sugere instalação antes do login', () => {
    expect(render({ authenticated: false, updateAvailable: false, canInstall: true })).toBe('');
  });

  it('mostra a nova versão antes do login sem flutuar sobre a tela', () => {
    const html = render({ authenticated: false, updateAvailable: true, canInstall: true });
    expect(html).toContain('Uma nova versão está pronta');
    expect(html).toContain('Atualizar');
    expect(html).not.toContain('Instale o AEGIS');
    expect(html).not.toContain('fixed');
  });

  it('mostra os dois avisos com a sessão aberta', () => {
    const html = render({ authenticated: true, updateAvailable: true, canInstall: true });
    expect(html).toContain('Uma nova versão está pronta');
    expect(html).toContain('Instale o AEGIS');
  });
});
