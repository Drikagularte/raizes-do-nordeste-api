"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.garantirDisponibilidade = garantirDisponibilidade;
const errors_1 = require("../shared/errors");
/**
 * Regra de estoque por unidade: o saldo nunca pode ficar negativo.
 * Uma venda (ou saída manual) só é aceita se houver quantidade disponível.
 */
function garantirDisponibilidade(disponivel, solicitado, field) {
    if (solicitado > disponivel) {
        throw new errors_1.ConflictError('ESTOQUE_INSUFICIENTE', 'Não há quantidade suficiente para um ou mais itens.', [
            { field, issue: `Disponível: ${disponivel}` },
        ]);
    }
}
//# sourceMappingURL=estoque.js.map