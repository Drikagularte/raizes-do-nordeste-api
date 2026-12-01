"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResultadoPagamentoSchema = exports.PagamentoSchema = exports.HistoricoSchema = exports.PedidoSchema = exports.PromocaoSchema = exports.ItemCardapioSchema = exports.ProdutoSchema = exports.UnidadeSchema = exports.UsuarioSchema = exports.TipoDescontoEnum = exports.StatusPagamentoEnum = exports.FormaPagamentoEnum = exports.StatusPedidoEnum = exports.CanalPedidoEnum = exports.PerfilEnum = void 0;
const enums_1 = require("../../domain/shared/enums");
const registry_1 = require("../docs/registry");
/** Schemas de RESPOSTA (documentação). Refletem os mapeadores em application/mappers.ts. */
exports.PerfilEnum = registry_1.z.enum(enums_1.PERFIS).openapi('Perfil');
exports.CanalPedidoEnum = registry_1.z.enum(enums_1.CANAIS_PEDIDO).openapi('CanalPedido', { description: 'Canal de origem do pedido (multicanalidade)' });
exports.StatusPedidoEnum = registry_1.z.enum(enums_1.STATUS_PEDIDO).openapi('StatusPedido');
exports.FormaPagamentoEnum = registry_1.z.enum(enums_1.FORMAS_PAGAMENTO).openapi('FormaPagamento');
exports.StatusPagamentoEnum = registry_1.z.enum(enums_1.STATUS_PAGAMENTO).openapi('StatusPagamento');
exports.TipoDescontoEnum = registry_1.z.enum(enums_1.TIPOS_DESCONTO).openapi('TipoDesconto');
const dataHora = registry_1.z.string().datetime().or(registry_1.z.date()).openapi({ type: 'string', format: 'date-time', example: '2026-02-05T12:00:00.000Z' });
exports.UsuarioSchema = registry_1.registry.register('Usuario', registry_1.z.object({
    id: registry_1.z.number().int().openapi({ example: 5 }),
    nome: registry_1.z.string().openapi({ example: 'Maria Clara' }),
    email: registry_1.z.string().openapi({ example: 'maria@email.com' }),
    telefone: registry_1.z.string().nullable().openapi({ example: '81999990000' }),
    perfil: exports.PerfilEnum,
    unidadeId: registry_1.z.number().int().nullable(),
    saldoPontos: registry_1.z.number().int().openapi({ example: 120 }),
    consentimentoFidelidade: registry_1.z.boolean(),
    ativo: registry_1.z.boolean(),
    createdAt: dataHora,
}));
exports.UnidadeSchema = registry_1.registry.register('Unidade', registry_1.z.object({
    id: registry_1.z.number().int().openapi({ example: 1 }),
    nome: registry_1.z.string().openapi({ example: 'Raízes do Nordeste - Recife (Matriz)' }),
    cidade: registry_1.z.string().openapi({ example: 'Recife' }),
    uf: registry_1.z.string().openapi({ example: 'PE' }),
    endereco: registry_1.z.string().openapi({ example: 'Av. Boa Viagem, 1000' }),
    matriz: registry_1.z.boolean(),
    ativa: registry_1.z.boolean(),
}));
exports.ProdutoSchema = registry_1.registry.register('Produto', registry_1.z.object({
    id: registry_1.z.number().int().openapi({ example: 1 }),
    nome: registry_1.z.string().openapi({ example: 'Tapioca de Carne de Sol com Queijo Coalho' }),
    descricao: registry_1.z.string().nullable(),
    categoria: registry_1.z.string().openapi({ example: 'TAPIOCAS' }),
    preco: registry_1.z.number().openapi({ example: 24.9 }),
    ativo: registry_1.z.boolean(),
}));
exports.ItemCardapioSchema = registry_1.registry.register('ItemCardapio', exports.ProdutoSchema.extend({ disponivel: registry_1.z.boolean().openapi({ description: 'false quando o estoque da unidade está zerado' }) }));
exports.PromocaoSchema = registry_1.registry.register('Promocao', registry_1.z.object({
    id: registry_1.z.number().int(),
    codigo: registry_1.z.string().openapi({ example: 'BEMVINDO10' }),
    descricao: registry_1.z.string(),
    tipoDesconto: exports.TipoDescontoEnum,
    valor: registry_1.z.number().openapi({ example: 10 }),
    valorMinimoPedido: registry_1.z.number().openapi({ example: 0 }),
    unidadeId: registry_1.z.number().int().nullable(),
    canalPedido: exports.CanalPedidoEnum.nullable(),
    inicio: dataHora,
    fim: dataHora,
    ativa: registry_1.z.boolean(),
}));
exports.PedidoSchema = registry_1.registry.register('Pedido', registry_1.z.object({
    id: registry_1.z.number().int().openapi({ example: 9001 }),
    status: exports.StatusPedidoEnum,
    canalPedido: exports.CanalPedidoEnum,
    unidade: registry_1.z.object({ id: registry_1.z.number().int(), nome: registry_1.z.string() }),
    clienteId: registry_1.z.number().int().nullable(),
    formaPagamento: exports.FormaPagamentoEnum,
    itens: registry_1.z.array(registry_1.z.object({
        produtoId: registry_1.z.number().int(),
        nome: registry_1.z.string(),
        quantidade: registry_1.z.number().int(),
        precoUnitario: registry_1.z.number(),
        subtotal: registry_1.z.number(),
    })),
    subtotal: registry_1.z.number().openapi({ example: 59.8 }),
    desconto: registry_1.z.number().openapi({ example: 5.98 }),
    total: registry_1.z.number().openapi({ example: 53.82 }),
    codigoPromocao: registry_1.z.string().nullable(),
    pontosResgatados: registry_1.z.number().int(),
    pontosGerados: registry_1.z.number().int(),
    observacao: registry_1.z.string().nullable(),
    createdAt: dataHora,
    updatedAt: dataHora,
}));
exports.HistoricoSchema = registry_1.registry.register('HistoricoStatusPedido', registry_1.z.object({
    id: registry_1.z.number().int(),
    statusAnterior: exports.StatusPedidoEnum.nullable(),
    statusNovo: exports.StatusPedidoEnum,
    motivo: registry_1.z.string().nullable(),
    usuarioId: registry_1.z.number().int().nullable(),
    createdAt: dataHora,
}));
exports.PagamentoSchema = registry_1.registry.register('Pagamento', registry_1.z.object({
    id: registry_1.z.number().int().openapi({ example: 1 }),
    pedidoId: registry_1.z.number().int(),
    valor: registry_1.z.number().openapi({ example: 53.82 }),
    formaPagamento: exports.FormaPagamentoEnum,
    status: exports.StatusPagamentoEnum,
    provedor: registry_1.z.string().openapi({ example: 'MOCK_GATEWAY' }),
    transacaoExternaId: registry_1.z.string().nullable().openapi({ example: 'mock_3f2b...' }),
    motivoRecusa: registry_1.z.string().nullable(),
    gateway: registry_1.z.record(registry_1.z.unknown()).nullable().openapi({ description: 'Payload de retorno do gateway (mock)' }),
    createdAt: dataHora,
    updatedAt: dataHora,
}));
exports.ResultadoPagamentoSchema = registry_1.registry.register('ResultadoPagamento', registry_1.z.object({
    mensagem: registry_1.z.string().openapi({ example: 'Pagamento aprovado. Pedido enviado para a cozinha.' }),
    pagamento: exports.PagamentoSchema,
    pedido: registry_1.z.object({ id: registry_1.z.number().int(), status: exports.StatusPedidoEnum }),
}));
//# sourceMappingURL=dtos.js.map