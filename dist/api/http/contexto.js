"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ctx = ctx;
exports.ctxAnonimo = ctxAnonimo;
const errors_1 = require("../../domain/shared/errors");
/** Monta o contexto do caso de uso a partir da requisição HTTP autenticada. */
function ctx(req) {
    if (!req.usuario)
        throw new errors_1.UnauthorizedError();
    return { usuario: req.usuario, ip: req.ip, requestId: req.requestId };
}
function ctxAnonimo(req) {
    return { usuario: req.usuario, ip: req.ip, requestId: req.requestId };
}
//# sourceMappingURL=contexto.js.map