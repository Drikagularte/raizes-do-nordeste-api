import {
  CANAIS_PEDIDO,
  FORMAS_PAGAMENTO,
  PERFIS,
  STATUS_PAGAMENTO,
  STATUS_PEDIDO,
  TIPOS_DESCONTO,
} from '../../domain/shared/enums';
import { registry, z } from '../docs/registry';

/** Schemas de RESPOSTA (documentação). Refletem os mapeadores em application/mappers.ts. */

export const PerfilEnum = z.enum(PERFIS).openapi('Perfil');
export const CanalPedidoEnum = z.enum(CANAIS_PEDIDO).openapi('CanalPedido', { description: 'Canal de origem do pedido (multicanalidade)' });
export const StatusPedidoEnum = z.enum(STATUS_PEDIDO).openapi('StatusPedido');
export const FormaPagamentoEnum = z.enum(FORMAS_PAGAMENTO).openapi('FormaPagamento');
export const StatusPagamentoEnum = z.enum(STATUS_PAGAMENTO).openapi('StatusPagamento');
export const TipoDescontoEnum = z.enum(TIPOS_DESCONTO).openapi('TipoDesconto');

const dataHora = z.string().datetime().or(z.date()).openapi({ type: 'string', format: 'date-time', example: '2026-02-05T12:00:00.000Z' });

export const UsuarioSchema = registry.register(
  'Usuario',
  z.object({
    id: z.number().int().openapi({ example: 5 }),
    nome: z.string().openapi({ example: 'Maria Clara' }),
    email: z.string().openapi({ example: 'maria@email.com' }),
    telefone: z.string().nullable().openapi({ example: '81999990000' }),
    perfil: PerfilEnum,
    unidadeId: z.number().int().nullable(),
    saldoPontos: z.number().int().openapi({ example: 120 }),
    consentimentoFidelidade: z.boolean(),
    ativo: z.boolean(),
    createdAt: dataHora,
  }),
);

export const UnidadeSchema = registry.register(
  'Unidade',
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    nome: z.string().openapi({ example: 'Raízes do Nordeste - Recife (Matriz)' }),
    cidade: z.string().openapi({ example: 'Recife' }),
    uf: z.string().openapi({ example: 'PE' }),
    endereco: z.string().openapi({ example: 'Av. Boa Viagem, 1000' }),
    matriz: z.boolean(),
    ativa: z.boolean(),
  }),
);

export const ProdutoSchema = registry.register(
  'Produto',
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    nome: z.string().openapi({ example: 'Tapioca de Carne de Sol com Queijo Coalho' }),
    descricao: z.string().nullable(),
    categoria: z.string().openapi({ example: 'TAPIOCAS' }),
    preco: z.number().openapi({ example: 24.9 }),
    ativo: z.boolean(),
  }),
);

export const ItemCardapioSchema = registry.register('ItemCardapio', ProdutoSchema.extend({ disponivel: z.boolean().openapi({ description: 'false quando o estoque da unidade está zerado' }) }));

export const PromocaoSchema = registry.register(
  'Promocao',
  z.object({
    id: z.number().int(),
    codigo: z.string().openapi({ example: 'BEMVINDO10' }),
    descricao: z.string(),
    tipoDesconto: TipoDescontoEnum,
    valor: z.number().openapi({ example: 10 }),
    valorMinimoPedido: z.number().openapi({ example: 0 }),
    unidadeId: z.number().int().nullable(),
    canalPedido: CanalPedidoEnum.nullable(),
    inicio: dataHora,
    fim: dataHora,
    ativa: z.boolean(),
  }),
);

export const PedidoSchema = registry.register(
  'Pedido',
  z.object({
    id: z.number().int().openapi({ example: 9001 }),
    status: StatusPedidoEnum,
    canalPedido: CanalPedidoEnum,
    unidade: z.object({ id: z.number().int(), nome: z.string() }),
    clienteId: z.number().int().nullable(),
    formaPagamento: FormaPagamentoEnum,
    itens: z.array(
      z.object({
        produtoId: z.number().int(),
        nome: z.string(),
        quantidade: z.number().int(),
        precoUnitario: z.number(),
        subtotal: z.number(),
      }),
    ),
    subtotal: z.number().openapi({ example: 59.8 }),
    desconto: z.number().openapi({ example: 5.98 }),
    total: z.number().openapi({ example: 53.82 }),
    codigoPromocao: z.string().nullable(),
    pontosResgatados: z.number().int(),
    pontosGerados: z.number().int(),
    observacao: z.string().nullable(),
    createdAt: dataHora,
    updatedAt: dataHora,
  }),
);

export const HistoricoSchema = registry.register(
  'HistoricoStatusPedido',
  z.object({
    id: z.number().int(),
    statusAnterior: StatusPedidoEnum.nullable(),
    statusNovo: StatusPedidoEnum,
    motivo: z.string().nullable(),
    usuarioId: z.number().int().nullable(),
    createdAt: dataHora,
  }),
);

export const PagamentoSchema = registry.register(
  'Pagamento',
  z.object({
    id: z.number().int().openapi({ example: 1 }),
    pedidoId: z.number().int(),
    valor: z.number().openapi({ example: 53.82 }),
    formaPagamento: FormaPagamentoEnum,
    status: StatusPagamentoEnum,
    provedor: z.string().openapi({ example: 'MOCK_GATEWAY' }),
    transacaoExternaId: z.string().nullable().openapi({ example: 'mock_3f2b...' }),
    motivoRecusa: z.string().nullable(),
    gateway: z.record(z.unknown()).nullable().openapi({ description: 'Payload de retorno do gateway (mock)' }),
    createdAt: dataHora,
    updatedAt: dataHora,
  }),
);

export const ResultadoPagamentoSchema = registry.register(
  'ResultadoPagamento',
  z.object({
    mensagem: z.string().openapi({ example: 'Pagamento aprovado. Pedido enviado para a cozinha.' }),
    pagamento: PagamentoSchema,
    pedido: z.object({ id: z.number().int(), status: StatusPedidoEnum }),
  }),
);
