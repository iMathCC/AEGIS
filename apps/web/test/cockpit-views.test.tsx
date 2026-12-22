import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { OBSERVATION_KINDS } from '@/features/observations/kinds';
import { ObservationQuickCapture } from '@/features/observations/ObservationQuickCapture';
import { TodayPage } from '@/features/today/TodayPage';

function render(node: ReactNode): string {
  return renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>);
}

describe('Cockpit operacional diário', () => {
  it('renderiza as seções obrigatórias sem inventar dados durante o carregamento', () => {
    const html = render(<TodayPage timezone="America/Sao_Paulo" />);

    expect(html).toContain('Cockpit pessoal');
    expect(html).toContain('Visão geral do dia');
    expect(html).toContain('Atenção');
    expect(html).toContain('Agora: próxima ação recomendada');
    expect(html).toContain('Tarefas do dia e próximas');
    expect(html).toContain('Objetivos e projetos ativos');
    expect(html).toContain('Planejamento e capacidade');
    expect(html).toContain('Execução e resultado de hoje');
    expect(html).toContain('Captura rápida');
    expect(html).toContain('Registrar observação rápida');

    expect(html).toContain('Resumo do dia aguardando a leitura de execução.');
    expect(html).toContain('Atualização: aguardando resposta das fontes.');
    expect(html).toContain('Carregando tarefas do dia');
    expect(html).toContain('Carregando sinais de execução');
    expect(html).not.toContain('Nenhuma tarefa registrada');
    expect(html).not.toContain('Nenhuma observação registrada hoje.');
  });

  it('expõe os destinos do ciclo diário e a revisão diária', () => {
    const html = render(<TodayPage timezone="America/Sao_Paulo" />);

    expect(html).toContain('href="/revisao-diaria"');
    expect(html).toContain('href="/tarefas"');
    expect(html).toContain('href="/observacoes"');
    expect(html).toContain('href="/execucao"');
    expect(html).toContain('href="/planejamento"');
  });

  it('reutiliza o contrato de observações na captura rápida', () => {
    const html = render(
      <ObservationQuickCapture
        today="2026-11-23"
        timezone="America/Sao_Paulo"
        tasks={[{ id: '11111111-1111-4111-8111-111111111111', title: 'Tarefa em andamento' }]}
        onCreated={() => undefined}
      />,
    );

    expect(html).toContain('Registrar observação rápida');
    expect(html).toContain('Tarefa em andamento');
    expect(html).toContain('Sem tarefa relacionada');
    expect(html).toContain('Abrir histórico de observações');
    expect(html).toContain('Registro de hoje (2026-11-23) no fuso America/Sao_Paulo');
    for (const kind of OBSERVATION_KINDS) {
      expect(html).toContain(kind.label);
    }
    expect(html).not.toContain('Confiança de 0 a 1');
  });
});
