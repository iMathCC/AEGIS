import { describe, expect, it } from 'vitest';
import { csvCell, csvFileName, CSV_TABLES, toCsv } from '../src/features/settings/csv';

describe('CSV de exportação', () => {
  it('cita vírgula, aspas e quebra de linha', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('ele disse "oi"')).toBe('"ele disse ""oi"""');
    expect(csvCell('l1\nl2')).toBe('"l1\nl2"');
  });
  it('neutraliza injeção de fórmula em texto, sem mexer em números', () => {
    for (const bad of ['=1+1', '+cmd', '-2+3', '@SUM(A1)', '\tx', '\rx']) {
      expect(csvCell(bad).replace(/^"/, '')).toMatch(/^'/);
    }
    expect(csvCell(-1500)).toBe('-1500');
    expect(csvCell('valor normal')).toBe('valor normal');
  });
  it('nulos viram vazio e objetos viram JSON', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });
  it('monta cabeçalho pela união das colunas, com BOM e CRLF', () => {
    const csv = toCsv([
      { id: 'a', nome: 'x' },
      { id: 'b', extra: '=1' },
    ]);
    expect(csv.startsWith('\uFEFFid,nome,extra\r\n')).toBe(true);
    expect(csv).toContain('a,x,\r\n');
    expect(csv).toContain("b,,'=1\r\n");
  });
  it('sem linhas gera só o cabeçalho vazio', () => {
    expect(toCsv([])).toBe('\uFEFF\r\n');
  });
  it('nomes de arquivo e tabelas são previsíveis e sem duplicata', () => {
    expect(csvFileName('finance_transactions', new Date('2026-12-23T10:00:00Z'))).toBe(
      'aegis-finance_transactions-2026-12-23.csv',
    );
    const names = CSV_TABLES.map((t) => t.table);
    expect(new Set(names).size).toBe(names.length);
  });
});
