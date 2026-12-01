"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authService = void 0;
const env_1 = require("../../config/env");
const fidelidade_1 = require("../../domain/fidelidade/fidelidade");
const errors_1 = require("../../domain/shared/errors");
const lgpd_1 = require("../../domain/usuario/lgpd");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const password_1 = require("../../infrastructure/security/password");
const tokens_1 = require("../../infrastructure/security/tokens");
const contexto_1 = require("../contexto");
const mappers_1 = require("../mappers");
/** Caso de uso: cadastro de cliente, login, renovação e revogação de sessão. */
exports.authService = {
    async registrar(input, ctx) {
        const email = input.email.toLowerCase();
        if (await prisma_1.prisma.usuario.findUnique({ where: { email } })) {
            throw new errors_1.ConflictError('EMAIL_JA_CADASTRADO', 'Já existe uma conta com este e-mail.', [
                { field: 'email', issue: 'E-mail já cadastrado.' },
            ]);
        }
        const senhaHash = await (0, password_1.hashSenha)(input.senha);
        const usuario = await prisma_1.prisma.$transaction(async (tx) => {
            const criado = await tx.usuario.create({
                data: {
                    nome: input.nome,
                    email,
                    senhaHash,
                    telefone: input.telefone ?? null,
                    perfil: 'CLIENTE',
                    consentimentoFidelidade: input.consentimentoFidelidade ?? false,
                },
            });
            // Registro explícito (e versionado) de cada consentimento, aceito ou não.
            await tx.consentimento.createMany({
                data: [
                    { usuarioId: criado.id, tipo: 'FIDELIDADE', concedido: input.consentimentoFidelidade ?? false, versaoTermo: fidelidade_1.FIDELIDADE.VERSAO_TERMO, ip: ctx.ip ?? null },
                    { usuarioId: criado.id, tipo: 'MARKETING', concedido: input.consentimentoMarketing ?? false, versaoTermo: 'marketing-v1.0', ip: ctx.ip ?? null },
                ],
            });
            await (0, audit_logger_1.registrarAuditoria)({ ...(0, contexto_1.contextoAuditoria)(ctx), usuarioId: criado.id, perfil: 'CLIENTE' }, { acao: 'USUARIO_REGISTRADO', entidade: 'Usuario', entidadeId: criado.id }, tx);
            return criado;
        });
        return (0, mappers_1.usuarioPublico)(usuario);
    },
    async login(emailInformado, senha, ctx) {
        const email = emailInformado.toLowerCase();
        const usuario = await prisma_1.prisma.usuario.findUnique({ where: { email } });
        const senhaOk = await (0, password_1.compararSenha)(senha, usuario?.senhaHash ?? (0, password_1.obterHashFicticio)());
        if (!usuario || !usuario.ativo || !senhaOk) {
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), {
                acao: 'LOGIN_FALHA',
                entidade: 'Usuario',
                entidadeId: usuario?.id ?? null,
                detalhes: { email: (0, lgpd_1.mascararEmail)(email) },
            });
            // Mensagem genérica: não revela se o e-mail existe.
            throw new errors_1.UnauthorizedError('E-mail ou senha inválidos.', 'CREDENCIAIS_INVALIDAS');
        }
        const tokens = await emitirTokens(usuario.id, usuario.perfil, usuario.unidadeId);
        await (0, audit_logger_1.registrarAuditoria)({ ...(0, contexto_1.contextoAuditoria)(ctx), usuarioId: usuario.id, perfil: usuario.perfil }, { acao: 'LOGIN_SUCESSO', entidade: 'Usuario', entidadeId: usuario.id });
        return {
            ...tokens,
            usuario: { id: usuario.id, nome: usuario.nome, perfil: usuario.perfil, unidadeId: usuario.unidadeId },
        };
    },
    /** Rotação de refresh token: o token usado é revogado e um novo par é emitido. */
    async refresh(refreshToken) {
        const registro = await prisma_1.prisma.refreshToken.findUnique({
            where: { tokenHash: (0, tokens_1.sha256)(refreshToken) },
            include: { usuario: true },
        });
        const invalido = () => new errors_1.UnauthorizedError('Refresh token inválido ou expirado.', 'REFRESH_TOKEN_INVALIDO');
        if (!registro)
            throw invalido();
        if (registro.revokedAt) {
            // Reuso de token já revogado = possível roubo: encerra todas as sessões do usuário.
            await prisma_1.prisma.refreshToken.updateMany({ where: { usuarioId: registro.usuarioId, revokedAt: null }, data: { revokedAt: new Date() } });
            throw invalido();
        }
        if (registro.expiresAt < new Date() || !registro.usuario.ativo)
            throw invalido();
        // Revogação condicional: só uma renovação concorrente com o mesmo token vence.
        const revogado = await prisma_1.prisma.refreshToken.updateMany({ where: { id: registro.id, revokedAt: null }, data: { revokedAt: new Date() } });
        if (revogado.count === 0)
            throw invalido();
        const { usuario } = registro;
        return emitirTokens(usuario.id, usuario.perfil, usuario.unidadeId);
    },
    async logout(refreshToken, usuarioId) {
        await prisma_1.prisma.refreshToken.updateMany({
            where: { tokenHash: (0, tokens_1.sha256)(refreshToken), usuarioId, revokedAt: null },
            data: { revokedAt: new Date() },
        });
    },
};
async function emitirTokens(usuarioId, perfil, unidadeId) {
    const accessToken = (0, tokens_1.gerarAccessToken)({ sub: usuarioId, perfil, unidadeId });
    const refreshToken = (0, tokens_1.gerarRefreshToken)();
    await prisma_1.prisma.refreshToken.create({
        data: {
            usuarioId,
            tokenHash: (0, tokens_1.sha256)(refreshToken),
            expiresAt: new Date(Date.now() + env_1.env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000),
        },
    });
    return { accessToken, tokenType: 'Bearer', expiresIn: env_1.env.JWT_EXPIRES_IN, refreshToken };
}
//# sourceMappingURL=auth.service.js.map