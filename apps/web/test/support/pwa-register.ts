/** Substitui o módulo virtual do vite-plugin-pwa, que só existe no build. */
export function registerSW(): never {
  throw new Error('Use vi.mock neste teste.');
}
