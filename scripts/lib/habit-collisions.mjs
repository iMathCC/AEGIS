/** Mesma chave do serviço de hábitos: sem acento, sem espaço nas pontas, minúscula (pt-BR). */
export function habitNameKey(name) {
  return String(name).normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR');
}

/**
 * Grupos de hábitos ativos cujos nomes viram a mesma chave. Cada grupo traz os nomes como estão
 * gravados, para o proprietário decidir o que renomear ou arquivar.
 */
export function habitNameCollisions(habits) {
  const groups = new Map();
  for (const habit of habits) {
    const key = habitNameKey(habit.name);
    groups.set(key, [...(groups.get(key) ?? []), habit]);
  }
  return [...groups]
    .filter(([, items]) => items.length > 1)
    .map(([key, items]) => ({ key, habits: items }))
    .sort((a, b) => a.key.localeCompare(b.key));
}
