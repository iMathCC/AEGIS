#!/usr/bin/env node
/**
 * Gera os ícones do AEGIS (SVG + PNG do PWA) a partir de uma única geometria.
 * Usa o Chromium do Playwright já instalado para rasterizar: sem serviço externo, custo zero.
 * Uso: node scripts/generate-icons.mjs
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const OUT = resolve(import.meta.dirname, '../apps/web/public');
const BG = '#14161a';
const BRONZE = '#c9a15f';
const PAPER = '#ece8df';

/** Escudo + círculo e quadrado. `scale` encolhe a marca para a zona segura do ícone "maskable". */
function mark(scale) {
  return `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <path d="M256 56 L440 120 V248 C440 360 364 440 256 480 C148 440 72 360 72 248 V120 Z" stroke="${BRONZE}" stroke-width="22"/>
    <rect x="176" y="168" width="160" height="160" stroke="${PAPER}" stroke-width="8"/>
    <circle cx="256" cy="248" r="80" stroke="${PAPER}" stroke-width="8"/>
    <path d="M256 168V328M176 248H336" stroke="${BRONZE}" stroke-width="5" opacity=".8"/>
  </g>`;
}

const svg = (scale, radius) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="AEGIS"><rect width="512" height="512" rx="${radius}" fill="${BG}"/>${mark(scale)}</svg>\n`;

writeFileSync(resolve(OUT, 'icon.svg'), svg(1, 112));
writeFileSync(resolve(OUT, 'favicon.svg'), svg(1, 112));

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const targets = [
    ['icon-192.png', 192, svg(1, 112)],
    ['icon-512.png', 512, svg(1, 112)],
    // "Maskable": fundo sangrando até a borda e marca dentro da zona segura (~80%).
    ['maskable-512.png', 512, svg(0.72, 0)],
  ];
  for (const [file, size, markup] of targets) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px">${markup.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div></body>`,
    );
    await page.screenshot({ path: resolve(OUT, file), omitBackground: true });
  }
} finally {
  await browser.close();
}
console.log('Ícones gerados em', OUT);
