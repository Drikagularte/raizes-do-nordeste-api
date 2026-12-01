"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.estoqueService = void 0;
const estoque_1 = require("../../domain/estoque/estoque");
const errors_1 = require("../../domain/shared/errors");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const contexto_1 = require("../contexto");
const catalogo_service_1 = require("./catalogo.service");
/** Caso de uso: controle de estoque por unidade (consulta de saldo, entrada e saída). */
exports.estoqueService = {
    async saldo(unidadeId, ctx, filtros) {
        (0, contexto_1.garantirAcessoUnidade)(ctx.usuario, unidadeId);
        const unidade = await (0, catalogo_service_1.buscarUnidade)(unidadeId);
        // Indisponível = sem saldo OU produto inativo (mesma regra do campo `disponivel`).
        const where = { unidadeId, ...(filtros.apenasIndisponiveis ? { OR: [{ quantidade: { lte: 0 } }, { produto: { ativo: false } }] } : {}) };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.estoque.findMany({ where, include: { produto: true }, orderBy: { produtoId: 'asc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.estoque.count({ where }),
        ]);
        const pagina = (0, contexto_1.paginar)(itens.map((e) => ({
            produtoId: e.produtoId,
            produto: e.produto.nome,
            categoria: e.produto.categoria,
            quantidade: e.quantidade,
            disponivel: e.quantidade > 0 && e.produto.ativo,
            noCardapio: e.noCardapio,
            atualizadoEm: e.updatedAt,
        })), total, filtros);
        return { unidade: { id: unidade.id, nome: unidade.nome }, ...pagina };
    },
    /**
     * Registra ENTRADA (reposição) ou SAIDA (perda/avaria/consumo interno).
     * A saída usa update condicional (quantidade >= solicitada) dentro da transação,
     * garantindo que duas operações simultâneas não deixem o saldo negativo.
     */
    async movimentar(input, ctx) {
        (0, contexto_1.garantirAcessoUnidade)(ctx.usuario, input.unidadeId);
        await (0, catalogo_service_1.buscarUnidade)(input.unidadeId);
        const produto = await prisma_1.prisma.produto.findUnique({ where: { id: input.produtoId } });
        if (!produto)
            throw new errors_1.NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.', [{ field: 'produtoId', issue: `Produto ${input.produtoId} inexistente.` }]);
        return prisma_1.prisma.$transaction(async (tx) => {
            const chave = { unidadeId_produtoId: { unidadeId: input.unidadeId, produtoId: input.produtoId } };
            let saldoApos;
            if (input.tipo === 'ENTRADA') {
                const estoque = await tx.estoque.upsert({
                    where: chave,
                    create: { unidadeId: input.unidadeId, produtoId: input.produtoId, quantidade: input.quantidade },
                    update: { quantidade: { increment: input.quantidade } },
                });
                saldoApos = estoque.quantidade;
            }
            else {
                const r = await tx.estoque.updateMany({
                    where: { unidadeId: input.unidadeId, produtoId: input.produtoId, quantidade: { gte: input.quantidade } },
                    data: { quantidade: { decrement: input.quantidade } },
                });
                if (r.count === 0) {
                    const atual = await tx.estoque.findUnique({ where: chave });
                    (0, estoque_1.garantirDisponibilidade)(atual?.quantidade ?? 0, input.quantidade, 'quantidade');
                }
                saldoApos = (await tx.estoque.findUniqueOrThrow({ where: chave })).quantidade;
            }
            const mov = await tx.movimentacaoEstoque.create({
                data: { ...input, saldoApos, usuarioId: ctx.usuario.id },
            });
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'ESTOQUE_MOVIMENTADO', entidade: 'Estoque', entidadeId: `${input.unidadeId}:${input.produtoId}`, detalhes: { tipo: input.tipo, quantidade: input.quantidade, saldoApos } }, tx);
            return {
                id: mov.id,
                unidadeId: mov.unidadeId,
                produtoId: mov.produtoId,
                tipo: mov.tipo,
                quantidade: mov.quantidade,
                saldoApos: mov.saldoApos,
                motivo: mov.motivo,
                createdAt: mov.createdAt,
            };
        });
    },
    async movimentacoes(filtros, ctx) {
        (0, contexto_1.garantirAcessoUnidade)(ctx.usuario, filtros.unidadeId);
        const where = { unidadeId: filtros.unidadeId, ...(filtros.produtoId ? { produtoId: filtros.produtoId } : {}) };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.movimentacaoEstoque.findMany({ where, orderBy: { id: 'desc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.movimentacaoEstoque.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map((m) => ({
            id: m.id,
            produtoId: m.produtoId,
            tipo: m.tipo,
            quantidade: m.quantidade,
            saldoApos: m.saldoApos,
            motivo: m.motivo,
            pedidoId: m.pedidoId,
            usuarioId: m.usuarioId,
            createdAt: m.createdAt,
        })), total, filtros);
    },
};
//# sourceMappingURL=estoque.service.js.map