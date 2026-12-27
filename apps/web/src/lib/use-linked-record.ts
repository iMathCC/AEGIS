import { useEffect, useRef } from 'react';

/** Abre uma vez o registro indicado no endereço; depois disso a escolha é de quem usa a tela. */
export function useLinkedRecord(id: string | null | undefined, select: (id: string) => void): void {
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (id === null || id === undefined || applied.current === id) return;
    applied.current = id;
    select(id);
  }, [id, select]);
}
