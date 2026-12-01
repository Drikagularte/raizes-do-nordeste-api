"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calcularDescontoPromocao = calcularDescontoPromocao;
const errors_1 = require("../shared/errors");
function calcularDescontoPromocao(promo, ctx) {
    const invalida = (issue) => new errors_1.ValidationError('Promoção não aplicável a este pedido.', [{ field: 'codigoPromocao', issue }], 'PROMOCAO_INVALIDA');
    if (!promo.ativa)
        throw invalida('Promoção inativa.');
    if (ctx.agora < promo.inicio || ctx.agora > promo.fim)
        throw invalida('Promoção fora do período de vigência.');
    if (promo.unidadeId !== null && promo.unidadeId !== ctx.unidadeId)
        throw invalida('Promoção não válida para esta unidade.');
    if (promo.canalPedido !== null && promo.canalPedido !== ctx.canalPedido) {
        throw invalida(`Promoção válida apenas para o canal ${promo.canalPedido}.`);
    }
    if (ctx.subtotalCents < promo.valorMinimoPedidoCents) {
        throw invalida(`Valor mínimo do pedido: R$ ${(promo.valorMinimoPedidoCents / 100).toFixed(2)}.`);
    }
    const desconto = promo.tipoDesconto === 'PERCENTUAL'
        ? Math.floor((ctx.subtotalCents * promo.valor) / 100)
        : Math.round(promo.valor * 100);
    return Math.min(desconto, ctx.subtotalCents);
}
//# sourceMappingURL=promocao.js.map