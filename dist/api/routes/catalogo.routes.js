"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.promocoesRouter = exports.estoqueRouter = exports.produtosRouter = exports.unidadesRouter = void 0;
const express_1 = require("express");
const catalogo_service_1 = require("../../application/services/catalogo.service");
const estoque_service_1 = require("../../application/services/estoque.service");
const enums_1 = require("../../domain/shared/enums");
const registry_1 = require("../docs/registry");
const contexto_1 = require("../http/contexto");
const route_1 = require("../http/route");
const common_1 = require("../schemas/common");
const dtos_1 = require("../schemas/dtos");
exports.unidadesRouter = (0, express_1.Router)();
exports.produtosRouter = (0, express_1.Router)();
exports.estoqueRouter = (0, express_1.Router)();
exports.promocoesRouter = (0, express_1.Router)();
const Uf = registry_1.z.string().trim().length(2, 'UF deve ter 2 letras').regex(/^[A-Za-z]{2}$/, 'UF inválida');
const Preco = registry_1.z.number().positive('Preço deve ser maior que zero').max(10000).multipleOf(0.01, 'Máximo de 2 casas decimais');
/** Data/hora ISO 8601 com fuso (ex.: 2026-06-01T00:00:00Z). Rejeita null, números e formatos ambíguos. */
const DataHoraIso = registry_1.z
    .string({ invalid_type_error: 'Informe a data no formato ISO 8601 (ex.: 2026-06-01T00:00:00Z).' })
    .datetime({ offset: true, message: 'Informe a data no formato ISO 8601 (ex.: 2026-06-01T00:00:00Z).' })
    .transform((v) => new Date(v));
const Categoria = registry_1.z.string().trim().min(2).max(40).transform((c) => c.toUpperCase());
// ------------------------------------------------------------------ /unidades
(0, route_1.definirRota)(exports.unidadesRouter, {
    method: 'get',
    path: '/unidades',
    tag: 'Unidades',
    summary: 'Listar unidades da rede',
    auth: 'publico',
    query: common_1.PaginacaoQuery.extend({ uf: Uf.optional(), incluirInativas: common_1.boolQuery }),
    success: { status: 200, description: 'Página de unidades', schema: (0, common_1.pagina)(dtos_1.UnidadeSchema) },
    handler: (req) => catalogo_service_1.unidadeService.listar(req.validated.query),
});
(0, route_1.definirRota)(exports.unidadesRouter, {
    method: 'get',
    path: '/unidades/{id}',
    tag: 'Unidades',
    summary: 'Consultar unidade',
    auth: 'publico',
    params: common_1.IdParam,
    success: { status: 200, description: 'Unidade', schema: dtos_1.UnidadeSchema },
    errors: [404],
    handler: (req) => catalogo_service_1.unidadeService.obter(req.validated.params.id),
});
(0, route_1.definirRota)(exports.unidadesRouter, {
    method: 'get',
    path: '/unidades/{id}/cardapio',
    tag: 'Unidades',
    summary: 'Cardápio da unidade (com disponibilidade pelo estoque local)',
    description: 'Lista produtos ativos vinculados à unidade. Itens sem estoque aparecem com disponivel=false e não podem ser pedidos.',
    auth: 'publico',
    params: common_1.IdParam,
    query: registry_1.z.object({ categoria: Categoria.optional() }),
    success: { status: 200, description: 'Cardápio', schema: registry_1.z.object({ unidade: registry_1.z.object({ id: registry_1.z.number().int(), nome: registry_1.z.string() }), itens: registry_1.z.array(dtos_1.ItemCardapioSchema) }) },
    errors: [404],
    handler: (req) => catalogo_service_1.unidadeService.cardapio(req.validated.params.id, req.validated.query.categoria),
});
const UnidadeBody = registry_1.z.object({
    nome: registry_1.z.string().trim().min(3).max(100),
    cidade: registry_1.z.string().trim().min(2).max(60),
    uf: Uf,
    endereco: registry_1.z.string().trim().min(5).max(200),
    matriz: registry_1.z.boolean().optional(),
});
(0, route_1.definirRota)(exports.unidadesRouter, {
    method: 'post',
    path: '/unidades',
    tag: 'Unidades',
    summary: 'Cadastrar unidade',
    auth: ['ADMIN'],
    body: UnidadeBody,
    bodyExample: { nome: 'Raízes do Nordeste - Natal', cidade: 'Natal', uf: 'RN', endereco: 'Av. Engenheiro Roberto Freire, 500' },
    success: { status: 201, description: 'Unidade criada', schema: dtos_1.UnidadeSchema },
    errors: [409],
    handler: (req) => catalogo_service_1.unidadeService.criar(req.validated.body, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.unidadesRouter, {
    method: 'patch',
    path: '/unidades/{id}',
    tag: 'Unidades',
    summary: 'Atualizar unidade (inclui ativar/desativar)',
    auth: ['ADMIN'],
    params: common_1.IdParam,
    body: UnidadeBody.omit({ matriz: true }).partial().extend({ ativa: registry_1.z.boolean().optional() }),
    success: { status: 200, description: 'Unidade atualizada', schema: dtos_1.UnidadeSchema },
    errors: [404, 409],
    handler: (req) => catalogo_service_1.unidadeService.atualizar(req.validated.params.id, req.validated.body, (0, contexto_1.ctx)(req)),
});
// ------------------------------------------------------------------ /produtos
(0, route_1.definirRota)(exports.produtosRouter, {
    method: 'get',
    path: '/produtos',
    tag: 'Produtos',
    summary: 'Listar produtos (catálogo da rede)',
    auth: 'publico',
    query: common_1.PaginacaoQuery.extend({ categoria: Categoria.optional(), busca: registry_1.z.string().trim().max(60).optional(), incluirInativos: common_1.boolQuery }),
    success: { status: 200, description: 'Página de produtos', schema: (0, common_1.pagina)(dtos_1.ProdutoSchema) },
    handler: (req) => catalogo_service_1.produtoService.listar(req.validated.query),
});
(0, route_1.definirRota)(exports.produtosRouter, {
    method: 'get',
    path: '/produtos/{id}',
    tag: 'Produtos',
    summary: 'Consultar produto',
    auth: 'publico',
    params: common_1.IdParam,
    success: { status: 200, description: 'Produto', schema: dtos_1.ProdutoSchema },
    errors: [404],
    handler: (req) => catalogo_service_1.produtoService.obter(req.validated.params.id),
});
const ProdutoBody = registry_1.z.object({
    nome: registry_1.z.string().trim().min(3).max(100),
    descricao: registry_1.z.string().trim().max(300).optional(),
    categoria: Categoria,
    preco: Preco,
});
(0, route_1.definirRota)(exports.produtosRouter, {
    method: 'post',
    path: '/produtos',
    tag: 'Produtos',
    summary: 'Cadastrar produto',
    auth: ['ADMIN'],
    body: ProdutoBody,
    bodyExample: { nome: 'Cartola', descricao: 'Banana frita com queijo coalho, açúcar e canela', categoria: 'SOBREMESAS', preco: 16.5 },
    success: { status: 201, description: 'Produto criado', schema: dtos_1.ProdutoSchema },
    errors: [409],
    handler: (req) => catalogo_service_1.produtoService.criar(req.validated.body, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.produtosRouter, {
    method: 'patch',
    path: '/produtos/{id}',
    tag: 'Produtos',
    summary: 'Atualizar produto',
    auth: ['ADMIN'],
    params: common_1.IdParam,
    body: ProdutoBody.partial().extend({ ativo: registry_1.z.boolean().optional() }),
    success: { status: 200, description: 'Produto atualizado', schema: dtos_1.ProdutoSchema },
    errors: [404, 409],
    handler: (req) => catalogo_service_1.produtoService.atualizar(req.validated.params.id, req.validated.body, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.produtosRouter, {
    method: 'delete',
    path: '/produtos/{id}',
    tag: 'Produtos',
    summary: 'Inativar produto (exclusão lógica)',
    auth: ['ADMIN'],
    params: common_1.IdParam,
    success: { status: 204, description: 'Produto inativado' },
    errors: [404],
    handler: async (req) => {
        await catalogo_service_1.produtoService.inativar(req.validated.params.id, (0, contexto_1.ctx)(req));
    },
});
// ------------------------------------------------------------------ /estoque
(0, route_1.definirRota)(exports.estoqueRouter, {
    method: 'get',
    path: '/estoque',
    tag: 'Estoque',
    summary: 'Consultar saldo de estoque da unidade',
    description: 'Funcionários só consultam a própria unidade; ADMIN consulta qualquer unidade.',
    auth: ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA'],
    query: common_1.PaginacaoQuery.extend({ unidadeId: registry_1.z.coerce.number().int().positive(), apenasIndisponiveis: common_1.boolQuery }),
    success: {
        status: 200,
        description: 'Saldo por produto',
        schema: (0, common_1.pagina)(registry_1.z.object({ produtoId: registry_1.z.number().int(), produto: registry_1.z.string(), categoria: registry_1.z.string(), quantidade: registry_1.z.number().int(), disponivel: registry_1.z.boolean(), noCardapio: registry_1.z.boolean(), atualizadoEm: registry_1.z.string().openapi({ format: 'date-time' }) })).extend({ unidade: registry_1.z.object({ id: registry_1.z.number().int(), nome: registry_1.z.string() }) }),
    },
    errors: [404],
    handler: (req) => {
        const { unidadeId, ...filtros } = req.validated.query;
        return estoque_service_1.estoqueService.saldo(unidadeId, (0, contexto_1.ctx)(req), filtros);
    },
});
const MovimentacaoSchema = registry_1.z.object({
    id: registry_1.z.number().int(),
    unidadeId: registry_1.z.number().int().optional(),
    produtoId: registry_1.z.number().int(),
    tipo: registry_1.z.string().openapi({ example: 'ENTRADA' }),
    quantidade: registry_1.z.number().int(),
    saldoApos: registry_1.z.number().int(),
    motivo: registry_1.z.string().nullable(),
    createdAt: registry_1.z.string().or(registry_1.z.date()),
});
(0, route_1.definirRota)(exports.estoqueRouter, {
    method: 'post',
    path: '/estoque/movimentacoes',
    tag: 'Estoque',
    summary: 'Registrar entrada ou saída de estoque',
    description: 'ENTRADA soma ao saldo (cria o vínculo produto-unidade se não existir). SAIDA não pode deixar o saldo negativo (409 ESTOQUE_INSUFICIENTE).',
    auth: ['ADMIN', 'GERENTE'],
    body: registry_1.z.object({
        unidadeId: registry_1.z.number().int().positive(),
        produtoId: registry_1.z.number().int().positive(),
        tipo: registry_1.z.enum(enums_1.TIPOS_MOVIMENTACAO_MANUAL),
        quantidade: registry_1.z.number().int('Quantidade deve ser inteira').positive('Quantidade deve ser maior que zero').max(10000),
        motivo: registry_1.z.string().trim().max(200).optional(),
    }),
    bodyExample: { unidadeId: 1, produtoId: 1, tipo: 'ENTRADA', quantidade: 20, motivo: 'Reposição semanal' },
    success: { status: 201, description: 'Movimentação registrada', schema: MovimentacaoSchema },
    errors: [404, 409],
    handler: (req) => estoque_service_1.estoqueService.movimentar(req.validated.body, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.estoqueRouter, {
    method: 'get',
    path: '/estoque/movimentacoes',
    tag: 'Estoque',
    summary: 'Histórico de movimentações da unidade',
    auth: ['ADMIN', 'GERENTE'],
    query: common_1.PaginacaoQuery.extend({ unidadeId: registry_1.z.coerce.number().int().positive(), produtoId: registry_1.z.coerce.number().int().positive().optional() }),
    success: { status: 200, description: 'Página de movimentações', schema: (0, common_1.pagina)(MovimentacaoSchema.extend({ pedidoId: registry_1.z.number().int().nullable(), usuarioId: registry_1.z.number().int().nullable() })) },
    handler: (req) => estoque_service_1.estoqueService.movimentacoes(req.validated.query, (0, contexto_1.ctx)(req)),
});
// ------------------------------------------------------------------ /promocoes
(0, route_1.definirRota)(exports.promocoesRouter, {
    method: 'get',
    path: '/promocoes',
    tag: 'Promoções',
    summary: 'Listar promoções vigentes',
    auth: 'publico',
    query: common_1.PaginacaoQuery.extend({ unidadeId: registry_1.z.coerce.number().int().positive().optional(), canalPedido: dtos_1.CanalPedidoEnum.optional() }),
    success: { status: 200, description: 'Promoções vigentes', schema: (0, common_1.pagina)(dtos_1.PromocaoSchema) },
    handler: (req) => catalogo_service_1.promocaoService.listarVigentes(req.validated.query),
});
(0, route_1.definirRota)(exports.promocoesRouter, {
    method: 'post',
    path: '/promocoes',
    tag: 'Promoções',
    summary: 'Criar promoção/campanha',
    description: 'GERENTE só cria promoções da própria unidade; ADMIN pode criar para a rede toda (unidadeId nulo).',
    auth: ['ADMIN', 'GERENTE'],
    body: registry_1.z.object({
        codigo: registry_1.z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_-]+$/, 'Use apenas letras, números, _ e -'),
        descricao: registry_1.z.string().trim().min(3).max(200),
        tipoDesconto: registry_1.z.enum(enums_1.TIPOS_DESCONTO),
        valor: registry_1.z.number().positive().max(10000).multipleOf(0.01, 'Máximo de 2 casas decimais'),
        valorMinimoPedido: registry_1.z.number().min(0).max(100000).multipleOf(0.01, 'Máximo de 2 casas decimais').optional(),
        unidadeId: registry_1.z.number().int().positive().nullable().optional(),
        canalPedido: registry_1.z.enum(enums_1.CANAIS_PEDIDO).nullable().optional(),
        inicio: DataHoraIso,
        fim: DataHoraIso,
    }),
    bodyExample: { codigo: 'SAOJOAO15', descricao: '15% no São João', tipoDesconto: 'PERCENTUAL', valor: 15, valorMinimoPedido: 30, canalPedido: 'APP', inicio: '2026-06-01T00:00:00Z', fim: '2026-06-30T23:59:59Z' },
    success: { status: 201, description: 'Promoção criada', schema: dtos_1.PromocaoSchema },
    errors: [404, 409],
    handler: (req) => catalogo_service_1.promocaoService.criar(req.validated.body, (0, contexto_1.ctx)(req)),
});
//# sourceMappingURL=catalogo.routes.js.map