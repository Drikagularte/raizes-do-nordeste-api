"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.promocaoService = exports.produtoService = exports.unidadeService = void 0;
exports.buscarUnidade = buscarUnidade;
const errors_1 = require("../../domain/shared/errors");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const contexto_1 = require("../contexto");
const mappers_1 = require("../mappers");
/** Casos de uso de catálogo: unidades da rede, produtos, cardápio por unidade e promoções. */
async function buscarUnidade(id, exigirAtiva = false) {
    const unidade = await prisma_1.prisma.unidade.findUnique({ where: { id } });
    if (!unidade || (exigirAtiva && !unidade.ativa)) {
        throw new errors_1.NotFoundError('UNIDADE_NAO_ENCONTRADA', 'Unidade não encontrada.', [{ field: 'unidadeId', issue: `Unidade ${id} inexistente ou inativa.` }]);
    }
    return unidade;
}
async function buscarProduto(id) {
    const produto = await prisma_1.prisma.produto.findUnique({ where: { id } });
    if (!produto)
        throw new errors_1.NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.');
    return produto;
}
exports.unidadeService = {
    async listar(filtros) {
        const where = { ...(filtros.uf ? { uf: filtros.uf.toUpperCase() } : {}), ...(filtros.incluirInativas ? {} : { ativa: true }) };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.unidade.findMany({ where, orderBy: [{ matriz: 'desc' }, { id: 'asc' }], ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.unidade.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map(mappers_1.unidadeDto), total, filtros);
    },
    async obter(id) {
        return (0, mappers_1.unidadeDto)(await buscarUnidade(id));
    },
    async criar(input, ctx) {
        if (await prisma_1.prisma.unidade.findUnique({ where: { nome: input.nome } })) {
            throw new errors_1.ConflictError('UNIDADE_JA_EXISTE', 'Já existe uma unidade com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
        }
        const unidade = await prisma_1.prisma.unidade.create({ data: { ...input, uf: input.uf.toUpperCase() } });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'UNIDADE_CRIADA', entidade: 'Unidade', entidadeId: unidade.id });
        return (0, mappers_1.unidadeDto)(unidade);
    },
    async atualizar(id, input, ctx) {
        await buscarUnidade(id);
        if (input.nome) {
            const outra = await prisma_1.prisma.unidade.findUnique({ where: { nome: input.nome } });
            if (outra && outra.id !== id)
                throw new errors_1.ConflictError('UNIDADE_JA_EXISTE', 'Já existe uma unidade com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
        }
        const unidade = await prisma_1.prisma.unidade.update({ where: { id }, data: { ...input, ...(input.uf ? { uf: input.uf.toUpperCase() } : {}) } });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'UNIDADE_ATUALIZADA', entidade: 'Unidade', entidadeId: id, detalhes: { campos: Object.keys(input) } });
        return (0, mappers_1.unidadeDto)(unidade);
    },
    /** Cardápio da unidade: produtos ativos vinculados ao estoque da unidade, com disponibilidade. */
    async cardapio(unidadeId, categoria) {
        const unidade = await buscarUnidade(unidadeId, true);
        const estoques = await prisma_1.prisma.estoque.findMany({
            where: { unidadeId, noCardapio: true, produto: { ativo: true, ...(categoria ? { categoria } : {}) } },
            include: { produto: true },
            orderBy: [{ produto: { categoria: 'asc' } }, { produto: { nome: 'asc' } }],
        });
        return {
            unidade: { id: unidade.id, nome: unidade.nome },
            itens: estoques.map((e) => ({ ...(0, mappers_1.produtoDto)(e.produto), disponivel: e.quantidade > 0 })),
        };
    },
};
exports.produtoService = {
    async listar(filtros) {
        const where = {
            ...(filtros.incluirInativos ? {} : { ativo: true }),
            ...(filtros.categoria ? { categoria: filtros.categoria } : {}),
            ...(filtros.busca ? { nome: { contains: filtros.busca } } : {}),
        };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.produto.findMany({ where, orderBy: { id: 'asc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.produto.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map(mappers_1.produtoDto), total, filtros);
    },
    async obter(id) {
        return (0, mappers_1.produtoDto)(await buscarProduto(id));
    },
    async criar(input, ctx) {
        if (await prisma_1.prisma.produto.findUnique({ where: { nome: input.nome } })) {
            throw new errors_1.ConflictError('PRODUTO_JA_EXISTE', 'Já existe um produto com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
        }
        const produto = await prisma_1.prisma.produto.create({ data: input });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PRODUTO_CRIADO', entidade: 'Produto', entidadeId: produto.id, detalhes: { nome: produto.nome, preco: input.preco } });
        return (0, mappers_1.produtoDto)(produto);
    },
    async atualizar(id, input, ctx) {
        const anterior = await buscarProduto(id);
        if (input.nome && input.nome !== anterior.nome && (await prisma_1.prisma.produto.findUnique({ where: { nome: input.nome } }))) {
            throw new errors_1.ConflictError('PRODUTO_JA_EXISTE', 'Já existe um produto com este nome.', [{ field: 'nome', issue: 'Nome em uso.' }]);
        }
        const produto = await prisma_1.prisma.produto.update({ where: { id }, data: input });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), {
            acao: 'PRODUTO_ATUALIZADO',
            entidade: 'Produto',
            entidadeId: id,
            detalhes: { campos: Object.keys(input), ...(input.preco !== undefined ? { precoAnterior: Number(anterior.preco), precoNovo: input.preco } : {}) },
        });
        return (0, mappers_1.produtoDto)(produto);
    },
    /** Exclusão lógica: preserva o histórico de pedidos que referenciam o produto. */
    async inativar(id, ctx) {
        await buscarProduto(id);
        await prisma_1.prisma.produto.update({ where: { id }, data: { ativo: false } });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PRODUTO_INATIVADO', entidade: 'Produto', entidadeId: id });
    },
};
exports.promocaoService = {
    async listarVigentes(filtros) {
        const agora = new Date();
        const where = {
            ativa: true,
            inicio: { lte: agora },
            fim: { gte: agora },
            ...(filtros.unidadeId ? { OR: [{ unidadeId: null }, { unidadeId: filtros.unidadeId }] } : {}),
            ...(filtros.canalPedido ? { AND: [{ OR: [{ canalPedido: null }, { canalPedido: filtros.canalPedido }] }] } : {}),
        };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.promocao.findMany({ where, orderBy: { id: 'asc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.promocao.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map(mappers_1.promocaoDto), total, filtros);
    },
    async criar(input, ctx) {
        const codigo = input.codigo.toUpperCase();
        if (input.fim <= input.inicio)
            throw new errors_1.ValidationError('Período inválido.', [{ field: 'fim', issue: 'Deve ser posterior a inicio.' }]);
        if (input.tipoDesconto === 'PERCENTUAL' && input.valor > 100) {
            throw new errors_1.ValidationError('Percentual inválido.', [{ field: 'valor', issue: 'Percentual deve estar entre 0 e 100.' }]);
        }
        // Gerente só cria promoção para a própria unidade.
        let unidadeId = input.unidadeId ?? null;
        if (ctx.usuario.perfil === 'GERENTE') {
            if (unidadeId !== null && unidadeId !== ctx.usuario.unidadeId) {
                throw new errors_1.ForbiddenError('Gerente só cria promoções para a própria unidade.');
            }
            unidadeId = ctx.usuario.unidadeId;
        }
        if (unidadeId !== null)
            await buscarUnidade(unidadeId, true);
        if (await prisma_1.prisma.promocao.findUnique({ where: { codigo } })) {
            throw new errors_1.ConflictError('PROMOCAO_JA_EXISTE', 'Já existe uma promoção com este código.', [{ field: 'codigo', issue: 'Código em uso.' }]);
        }
        const promocao = await prisma_1.prisma.promocao.create({
            data: {
                codigo,
                descricao: input.descricao,
                tipoDesconto: input.tipoDesconto,
                valor: input.valor,
                valorMinimoPedido: input.valorMinimoPedido ?? 0,
                unidadeId,
                canalPedido: input.canalPedido ?? null,
                inicio: input.inicio,
                fim: input.fim,
            },
        });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PROMOCAO_CRIADA', entidade: 'Promocao', entidadeId: promocao.id, detalhes: { codigo } });
        return (0, mappers_1.promocaoDto)(promocao);
    },
};
//# sourceMappingURL=catalogo.service.js.map