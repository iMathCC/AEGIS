#!/usr/bin/env node
// Garante que o service worker gerado precarrega o shell (HTML, JS e CSS).
// Já houve regressão silenciosa (override de dependência quebrou o glob do workbox):
// o build passava, mas o app deixava de abrir offline.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const sw = resolve(process.argv[2] ?? 'apps/web/dist/sw.js');
if (!existsSync(sw)) {
  console.error(`check-precache: ${sw} não existe (rode o build antes).`);
  process.exit(1);
}
const urls = [...readFileSync(sw, 'utf8').matchAll(/url:"([^"]+)"/g)].map((match) => match[1]);
const required = [
  ['index.html', (url) => url === 'index.html'],
  ['um bundle .js em assets/', (url) => /^assets\/.+\.js$/.test(url)],
  ['um arquivo .css em assets/', (url) => /^assets\/.+\.css$/.test(url)],
  ['manifest.webmanifest', (url) => url === 'manifest.webmanifest'],
];
const missing = required
  .filter(([, test]) => !urls.some((url) => test(url)))
  .map(([label]) => label);
if (missing.length > 0) {
  console.error(`check-precache: precache incompleto, faltando: ${missing.join(', ')}.`);
  process.exit(1);
}
const forbidden = urls.filter((url) => url.startsWith('api/') || url.includes('/api/'));
if (forbidden.length > 0) {
  console.error(`check-precache: rotas de API no precache: ${forbidden.join(', ')}`);
  process.exit(1);
}
console.log(`check-precache: ok (${urls.length} arquivos precarregados).`);
