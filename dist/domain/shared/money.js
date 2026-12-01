"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.toReais = exports.toCents = void 0;
/**
 * Valores monetários são calculados em centavos (inteiros) para evitar erros de
 * arredondamento de ponto flutuante, e convertidos para reais apenas na borda.
 */
const toCents = (reais) => Math.round(Number(reais.toString()) * 100);
exports.toCents = toCents;
const toReais = (cents) => Math.round(cents) / 100;
exports.toReais = toReais;
//# sourceMappingURL=money.js.map