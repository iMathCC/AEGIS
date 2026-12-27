import { useEffect, useRef, useState, type RefObject } from 'react';

/**
 * Verdadeiro quando o elemento está na tela ou a `margin` de entrar, e daí em diante. Serve para
 * adiar consulta ou desenho do que ainda não aparece; quem usa reserva o espaço.
 */
export function useNearViewport<T extends HTMLElement>(
  margin = '600px',
): readonly [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (near || element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: margin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near, margin]);
  return [ref, near];
}
