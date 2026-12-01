"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calcularItem = calcularItem;
exports.somarSubtotal = somarSubtotal;
exports.calcularTotal = calcularTotal;
exports.consolidarItens = consolidarItens;
function calcularItem(produtoId, quantidade, precoUnitarioCents) {
    return { produtoId, quantidade, precoUnitarioCents, subtotalCents: precoUnitarioCents * quantidade };
}
function somarSubtotal(itens) {
    return itens.reduce((acc, i) => acc + i.subtotalCents, 0);
}
function calcularTotal(subtotalCents, descontoPromocaoCents, descontoPontosCents) {
    return Math.max(0, subtotalCents - descontoPromocaoCents - descontoPontosCents);
}
/** Itens repetidos para o mesmo produto são consolidados em uma única linha (preserva a ordem). */
function consolidarItens(itens) {
    const mapa = new Map();
    for (const item of itens)
        mapa.set(item.produtoId, (mapa.get(item.produtoId) ?? 0) + item.quantidade);
    return [...mapa.entries()].map(([produtoId, quantidade]) => ({ produtoId, quantidade }));
}
//# sourceMappingURL=calculo-pedido.js.map