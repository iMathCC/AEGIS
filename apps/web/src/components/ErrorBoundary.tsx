import { Component, type ReactNode } from 'react';
import { ErrorPanel } from './states';

interface ErrorBoundaryProps {
  readonly title: string;
  readonly message: string;
  /** Ao mudar, o conteúdo é tentado de novo. */
  readonly resetKey?: string;
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly failed: boolean;
  readonly resetKey: string | undefined;
}

/** Falha ao carregar ou desenhar uma parte da tela não derruba o restante do app. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    { resetKey }: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): ErrorBoundaryState | null {
    return resetKey === state.resetKey ? null : { failed: false, resetKey };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorPanel
        title={this.props.title}
        message={this.props.message}
        onRetry={() => window.location.reload()}
      />
    );
  }
}
