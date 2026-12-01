"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.auditoriaService = exports.fidelidadeService = void 0;
const fidelidade_1 = require("../../domain/fidelidade/fidelidade");
const errors_1 = require("../../domain/shared/errors");
const prisma_1 = require("../../infrastructure/database/prisma");
const contexto_1 = require("../contexto");
/** Consulta do programa de fidelidade (saldo, regras e extrato). */
exports.fidelidadeService = {
    async saldo(usuarioId) {
        const u = await prisma_1.prisma.usuario.findUnique({ where: { id: usuarioId } });
        if (!u || !u.ativo)
            throw new errors_1.NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
        return {
            saldoPontos: u.saldoPontos,
            equivalenteEmReais: (u.saldoPontos * fidelidade_1.FIDELIDADE.CENTAVOS_POR_PONTO) / 100,
            consentimentoFidelidade: u.consentimentoFidelidade,
            regras: {
                pontosPorReal: fidelidade_1.FIDELIDADE.PONTOS_POR_REAL,
                valorDoPontoEmReais: fidelidade_1.FIDELIDADE.CENTAVOS_POR_PONTO / 100,
                resgateMinimo: fidelidade_1.FIDELIDADE.RESGATE_MINIMO,
                percentualMaximoDoPedido: fidelidade_1.FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE,
                versaoTermo: fidelidade_1.FIDELIDADE.VERSAO_TERMO,
            },
        };
    },
    async extrato(usuarioId, filtros) {
        const where = { usuarioId };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.transacaoFidelidade.findMany({ where, orderBy: { id: 'desc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.transacaoFidelidade.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map((t) => ({ id: t.id, tipo: t.tipo, pontos: t.pontos, saldoApos: t.saldoApos, pedidoId: t.pedidoId, descricao: t.descricao, createdAt: t.createdAt })), total, filtros);
    },
};
/** Consulta da trilha de auditoria (somente ADMIN). */
exports.auditoriaService = {
    async listar(filtros) {
        const where = {
            ...(filtros.acao ? { acao: filtros.acao } : {}),
            ...(filtros.entidade ? { entidade: filtros.entidade } : {}),
            ...(filtros.entidadeId ? { entidadeId: filtros.entidadeId } : {}),
            ...(filtros.usuarioId ? { usuarioId: filtros.usuarioId } : {}),
        };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.auditLog.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map((a) => ({
            id: a.id,
            acao: a.acao,
            entidade: a.entidade,
            entidadeId: a.entidadeId,
            usuarioId: a.usuarioId,
            perfil: a.perfil,
            detalhes: a.detalhes ? JSON.parse(a.detalhes) : null,
            ip: a.ip,
            requestId: a.requestId,
            createdAt: a.createdAt,
        })), total, filtros);
    },
};
//# sourceMappingURL=fidelidade-auditoria.service.js.map