"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.STATUS_PAGAVEIS = exports.STATUS_FINAIS = void 0;
exports.transicoesPossiveis = transicoesPossiveis;
exports.validarTransicao = validarTransicao;
const errors_1 = require("../shared/errors");
const TRANSICOES = {
    AGUARDANDO_PAGAMENTO: {
        PAGO: ['SISTEMA'],
        PAGAMENTO_RECUSADO: ['SISTEMA'],
        CANCELADO: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN', 'SISTEMA'],
    },
    PAGAMENTO_RECUSADO: {
        PAGO: ['SISTEMA'],
        AGUARDANDO_PAGAMENTO: ['SISTEMA'],
        CANCELADO: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN', 'SISTEMA'],
    },
    PAGO: {
        EM_PREPARO: ['COZINHA', 'GERENTE', 'ADMIN'],
        CANCELADO: ['ATENDENTE', 'GERENTE', 'ADMIN'],
    },
    EM_PREPARO: {
        PRONTO: ['COZINHA', 'GERENTE', 'ADMIN'],
    },
    PRONTO: {
        ENTREGUE: ['ATENDENTE', 'GERENTE', 'ADMIN'],
    },
    ENTREGUE: {},
    CANCELADO: {},
};
exports.STATUS_FINAIS = ['ENTREGUE', 'CANCELADO'];
/** Status que aceitam uma (nova) tentativa de pagamento. */
exports.STATUS_PAGAVEIS = ['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO'];
function transicoesPossiveis(atual) {
    return Object.keys(TRANSICOES[atual]);
}
/**
 * Valida se o ator pode levar o pedido de `atual` para `novo`.
 * - 409 TRANSICAO_STATUS_INVALIDA: a transição não existe no fluxo (ou é exclusiva do sistema).
 * - 403 ACESSO_NEGADO: a transição existe, mas o perfil não pode executá-la.
 */
function validarTransicao(atual, novo, ator) {
    const permitidos = TRANSICOES[atual][novo];
    if (!permitidos) {
        const possiveis = transicoesPossiveis(atual);
        throw new errors_1.ConflictError('TRANSICAO_STATUS_INVALIDA', `Não é possível alterar o pedido de ${atual} para ${novo}.`, [
            {
                field: 'status',
                issue: possiveis.length ? `Transições possíveis a partir de ${atual}: ${possiveis.join(', ')}` : 'Pedido em status final.',
            },
        ]);
    }
    if (!permitidos.includes(ator)) {
        if (permitidos.length === 1 && permitidos[0] === 'SISTEMA') {
            throw new errors_1.ConflictError('TRANSICAO_STATUS_INVALIDA', `O status ${novo} é definido apenas pelo fluxo de pagamento.`, [
                { field: 'status', issue: 'Use POST /pagamentos para pagar o pedido.' },
            ]);
        }
        throw new errors_1.ForbiddenError(`O perfil ${ator} não pode alterar o pedido de ${atual} para ${novo}.`);
    }
}
//# sourceMappingURL=status-pedido.js.map