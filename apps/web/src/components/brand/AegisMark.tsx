/**
 * Marca do AEGIS: escudo (a égide) contendo círculo e quadrado, o motivo geométrico
 * renascentista. Desenhada só com traço e `currentColor`, para valer nos dois temas.
 * Os ícones do PWA usam a mesma geometria (ver `public/icon.svg`).
 */
export function AegisMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinejoin="round"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M32 5 L55 13 V30 C55 44 45.5 54 32 59 C18.5 54 9 44 9 30 V13 Z" />
      <rect x="22" y="21" width="20" height="20" strokeWidth={2} />
      <circle cx="32" cy="31" r="10" strokeWidth={2} />
      <path d="M32 21v20M22 31h20" strokeWidth={1.25} opacity=".6" />
    </svg>
  );
}
