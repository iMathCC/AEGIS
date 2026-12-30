#!/usr/bin/env node
/**
 * Lista hábitos ativos cujos nomes colidem sem acento e sem maiúscula ("Inglês" e "ingles").
 * Somente leitura: um SELECT, nenhuma escrita. Serve para decidir o que renomear antes de publicar
 * a regra de nome único sem acento.
 *
 *   node scripts/check-habit-collisions.mjs                       # banco local
 *   node scripts/check-habit-collisions.mjs --mode remote --allow-remote \
 *     --config apps/api/wrangler.production.toml                  # produção (leitura)
 */
import { requireFile, resolveConfig, wrangler } from './lib/d1-ops.mjs';
import { habitNameCollisions } from './lib/habit-collisions.mjs';

function parseArgs(argv) {
  const args = { mode: 'local', config: null, allowRemote: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === '--mode') args.mode = argv[++index];
    else if (value === '--config') args.config = argv[++index];
    else if (value === '--allow-remote') args.allowRemote = true;
    else throw new Error(`Argumento desconhecido: ${value}`);
  }
  if (args.mode !== 'local' && args.mode !== 'remote') {
    throw new Error('--mode deve ser local ou remote.');
  }
  if (args.mode === 'remote' && !args.allowRemote) {
    throw new Error('Leitura remota exige --allow-remote explícito.');
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const configPath = resolveConfig(args.config);
requireFile(configPath, 'Configuração do Wrangler');

const output = wrangler(
  [
    'd1',
    'execute',
    'DB',
    '--json',
    '--command',
    'SELECT id, name, start_date AS startDate FROM habits WHERE end_date IS NULL ORDER BY position, name;',
  ],
  { configPath, mode: args.mode },
);
const groups = JSON.parse(output.slice(output.indexOf('[')));
if (groups.some((group) => group.success === false)) {
  throw new Error(`Falha na consulta: ${JSON.stringify(groups)}`);
}
const habits = groups.flatMap((group) => group.results ?? []);
const collisions = habitNameCollisions(habits);

console.log(`Hábitos ativos: ${habits.length} (${args.mode}).`);
if (collisions.length === 0) {
  console.log('Nenhuma colisão de nome sem acento.');
} else {
  console.log(
    `Colisões: ${collisions.length}. Nada foi alterado; decida o que renomear ou arquivar.`,
  );
  for (const { key, habits: items } of collisions) {
    console.log(`- "${key}":`);
    for (const habit of items) {
      console.log(`    ${habit.name}  (id ${habit.id}, desde ${habit.startDate})`);
    }
  }
}
