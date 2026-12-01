"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.autenticar = autenticar;
exports.autorizar = autorizar;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const errors_1 = require("../../domain/shared/errors");
const prisma_1 = require("../../infrastructure/database/prisma");
const tokens_1 = require("../../infrastructure/security/tokens");
/**
 * Autenticação: exige "Authorization: Bearer <JWT>" válido e usuário ainda ativo
 * (um usuário anonimizado/desativado perde o acesso imediatamente).
 */
async function autenticar(req, _res, next) {
    try {
        const header = req.headers.authorization;
        if (!header || !header.startsWith('Bearer ')) {
            throw new errors_1.UnauthorizedError('Token de acesso ausente. Envie o header Authorization: Bearer <token>.');
        }
        let payload;
        try {
            payload = (0, tokens_1.verificarAccessToken)(header.slice(7).trim());
        }
        catch (err) {
            if (err instanceof jsonwebtoken_1.default.TokenExpiredError)
                throw new errors_1.UnauthorizedError('Token de acesso expirado. Use POST /auth/refresh.', 'TOKEN_EXPIRADO');
            throw new errors_1.UnauthorizedError('Token de acesso inválido.', 'TOKEN_INVALIDO');
        }
        const usuario = await prisma_1.prisma.usuario.findUnique({ where: { id: payload.sub }, select: { id: true, ativo: true, perfil: true, unidadeId: true } });
        if (!usuario || !usuario.ativo)
            throw new errors_1.UnauthorizedError('Usuário inativo ou inexistente.', 'TOKEN_INVALIDO');
        // Perfil e lotação vêm do banco: mudanças de permissão valem na hora.
        req.usuario = { id: usuario.id, perfil: usuario.perfil, unidadeId: usuario.unidadeId };
        next();
    }
    catch (err) {
        next(err);
    }
}
/** Autorização por perfil (RBAC). */
function autorizar(...perfis) {
    return (req, _res, next) => {
        if (!req.usuario)
            return next(new errors_1.UnauthorizedError());
        if (!perfis.includes(req.usuario.perfil)) {
            return next(new errors_1.ForbiddenError(`Acesso permitido apenas para: ${perfis.join(', ')}.`));
        }
        next();
    };
}
//# sourceMappingURL=auth.js.map