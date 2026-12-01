"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.skipTake = exports.isFuncionarioDeUnidade = void 0;
exports.contextoAuditoria = contextoAuditoria;
exports.garantirAcessoUnidade = garantirAcessoUnidade;
exports.paginar = paginar;
const errors_1 = require("../domain/shared/errors");
function contextoAuditoria(ctx) {
    return { usuarioId: ctx.usuario?.id ?? null, perfil: ctx.usuario?.perfil ?? null, ip: ctx.ip ?? null, requestId: ctx.requestId ?? null };
}
const isFuncionarioDeUnidade = (u) => u.perfil === 'GERENTE' || u.perfil === 'ATENDENTE' || u.perfil === 'COZINHA';
exports.isFuncionarioDeUnidade = isFuncionarioDeUnidade;
/**
 * Escopo por unidade: ADMIN atua na rede inteira; gerente/atendente/cozinha
 * apenas na unidade em que estão lotados.
 */
function garantirAcessoUnidade(u, unidadeId) {
    if (u.perfil === 'ADMIN')
        return;
    if ((0, exports.isFuncionarioDeUnidade)(u) && u.unidadeId === unidadeId)
        return;
    throw new errors_1.ForbiddenError('Você só pode operar na unidade em que está lotado.');
}
function paginar(data, total, { page, limit }) {
    return { data, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}
const skipTake = ({ page, limit }) => ({ skip: (page - 1) * limit, take: limit });
exports.skipTake = skipTake;
//# sourceMappingURL=contexto.js.map