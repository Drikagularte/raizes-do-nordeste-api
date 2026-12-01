"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FIDELIDADE = void 0;
exports.calcularPontosGanhos = calcularPontosGanhos;
exports.calcularDescontoResgate = calcularDescontoResgate;
const errors_1 = require("../shared/errors");
/**
 * Programa de fidelidade "Raízes+":
 *  - ACÚMULO: 1 ponto para cada R$ 1,00 do total pago (arredondado para baixo),
 *    creditado somente quando o pagamento é APROVADO e o cliente consentiu (LGPD).
 *  - RESGATE: 1 ponto = R$ 0,10 de desconto; mínimo de 100 pontos por resgate;
 *    o desconto por pontos não pode passar de 50% do valor após a promoção.
 *  - Cancelamento devolve os pontos resgatados e retira os pontos acumulados no pedido.
 */
exports.FIDELIDADE = {
    PONTOS_POR_REAL: 1,
    CENTAVOS_POR_PONTO: 10,
    RESGATE_MINIMO: 100,
    PERCENTUAL_MAXIMO_RESGATE: 50,
    VERSAO_TERMO: 'fidelidade-v1.0',
};
function calcularPontosGanhos(totalPagoCents) {
    return Math.floor(totalPagoCents / 100) * exports.FIDELIDADE.PONTOS_POR_REAL;
}
/** Retorna o desconto (centavos) correspondente aos pontos resgatados. */
function calcularDescontoResgate({ pontos, saldo, consentimento, valorBaseCents }) {
    if (pontos === 0)
        return 0;
    if (!consentimento) {
        throw new errors_1.ConflictError('FIDELIDADE_SEM_CONSENTIMENTO', 'O cliente precisa aceitar o programa de fidelidade antes de resgatar pontos.', [{ field: 'pontosResgatar', issue: 'Consentimento FIDELIDADE não concedido.' }]);
    }
    if (pontos < exports.FIDELIDADE.RESGATE_MINIMO) {
        throw new errors_1.ValidationError('Resgate abaixo do mínimo.', [
            { field: 'pontosResgatar', issue: `Mínimo de ${exports.FIDELIDADE.RESGATE_MINIMO} pontos por resgate.` },
        ]);
    }
    if (pontos > saldo) {
        throw new errors_1.ConflictError('SALDO_PONTOS_INSUFICIENTE', 'Saldo de pontos insuficiente para o resgate.', [
            { field: 'pontosResgatar', issue: `Saldo disponível: ${saldo}` },
        ]);
    }
    const desconto = pontos * exports.FIDELIDADE.CENTAVOS_POR_PONTO;
    const maximo = Math.floor((valorBaseCents * exports.FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE) / 100);
    if (desconto > maximo) {
        throw new errors_1.ValidationError('Resgate acima do limite permitido.', [
            {
                field: 'pontosResgatar',
                issue: `O resgate cobre no máximo ${exports.FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE}% do pedido (até ${Math.floor(maximo / exports.FIDELIDADE.CENTAVOS_POR_PONTO)} pontos).`,
            },
        ]);
    }
    return desconto;
}
//# sourceMappingURL=fidelidade.js.map