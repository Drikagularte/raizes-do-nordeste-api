/**
 * Valores monetários são calculados em centavos (inteiros) para evitar erros de
 * arredondamento de ponto flutuante, e convertidos para reais apenas na borda.
 */
export const toCents = (reais: number | string | { toString(): string }): number =>
  Math.round(Number(reais.toString()) * 100);

export const toReais = (cents: number): number => Math.round(cents) / 100;
