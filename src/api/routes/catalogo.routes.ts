import { Router } from 'express';
import { produtoService, promocaoService, unidadeService } from '../../application/services/catalogo.service';
import { estoqueService } from '../../application/services/estoque.service';
import { CANAIS_PEDIDO, TIPOS_DESCONTO, TIPOS_MOVIMENTACAO_MANUAL } from '../../domain/shared/enums';
import { z } from '../docs/registry';
import { ctx } from '../http/contexto';
import { definirRota } from '../http/route';
import { boolQuery, IdParam, PaginacaoQuery, pagina } from '../schemas/common';
import { CanalPedidoEnum, ItemCardapioSchema, ProdutoSchema, PromocaoSchema, UnidadeSchema } from '../schemas/dtos';

export const unidadesRouter = Router();
export const produtosRouter = Router();
export const estoqueRouter = Router();
export const promocoesRouter = Router();

const Uf = z.string().trim().length(2, 'UF deve ter 2 letras').regex(/^[A-Za-z]{2}$/, 'UF inválida');
const Preco = z.number().positive('Preço deve ser maior que zero').max(10000).multipleOf(0.01, 'Máximo de 2 casas decimais');
/** Data/hora ISO 8601 com fuso (ex.: 2026-06-01T00:00:00Z). Rejeita null, números e formatos ambíguos. */
const DataHoraIso = z
  .string({ invalid_type_error: 'Informe a data no formato ISO 8601 (ex.: 2026-06-01T00:00:00Z).' })
  .datetime({ offset: true, message: 'Informe a data no formato ISO 8601 (ex.: 2026-06-01T00:00:00Z).' })
  .transform((v) => new Date(v));
const Categoria = z.string().trim().min(2).max(40).transform((c) => c.toUpperCase());

// Rotas de unidades.

definirRota(unidadesRouter, {
  method: 'get',
  path: '/unidades',
  tag: 'Unidades',
  summary: 'Listar unidades da rede',
  auth: 'publico',
  query: PaginacaoQuery.extend({ uf: Uf.optional(), incluirInativas: boolQuery }),
  success: { status: 200, description: 'Página de unidades', schema: pagina(UnidadeSchema) },
  handler: (req) => unidadeService.listar(req.validated.query),
});

definirRota(unidadesRouter, {
  method: 'get',
  path: '/unidades/{id}',
  tag: 'Unidades',
  summary: 'Consultar unidade',
  auth: 'publico',
  params: IdParam,
  success: { status: 200, description: 'Unidade', schema: UnidadeSchema },
  errors: [404],
  handler: (req) => unidadeService.obter(req.validated.params.id),
});

definirRota(unidadesRouter, {
  method: 'get',
  path: '/unidades/{id}/cardapio',
  tag: 'Unidades',
  summary: 'Cardápio da unidade (com disponibilidade pelo estoque local)',
  description: 'Lista produtos ativos vinculados à unidade. Itens sem estoque aparecem com disponivel=false e não podem ser pedidos.',
  auth: 'publico',
  params: IdParam,
  query: z.object({ categoria: Categoria.optional() }),
  success: { status: 200, description: 'Cardápio', schema: z.object({ unidade: z.object({ id: z.number().int(), nome: z.string() }), itens: z.array(ItemCardapioSchema) }) },
  errors: [404],
  handler: (req) => unidadeService.cardapio(req.validated.params.id, req.validated.query.categoria),
});

const UnidadeBody = z.object({
  nome: z.string().trim().min(3).max(100),
  cidade: z.string().trim().min(2).max(60),
  uf: Uf,
  endereco: z.string().trim().min(5).max(200),
  matriz: z.boolean().optional(),
});

definirRota(unidadesRouter, {
  method: 'post',
  path: '/unidades',
  tag: 'Unidades',
  summary: 'Cadastrar unidade',
  auth: ['ADMIN'],
  body: UnidadeBody,
  bodyExample: { nome: 'Raízes do Nordeste - Natal', cidade: 'Natal', uf: 'RN', endereco: 'Av. Engenheiro Roberto Freire, 500' },
  success: { status: 201, description: 'Unidade criada', schema: UnidadeSchema },
  errors: [409],
  handler: (req) => unidadeService.criar(req.validated.body, ctx(req)),
});

definirRota(unidadesRouter, {
  method: 'patch',
  path: '/unidades/{id}',
  tag: 'Unidades',
  summary: 'Atualizar unidade (inclui ativar/desativar)',
  auth: ['ADMIN'],
  params: IdParam,
  body: UnidadeBody.omit({ matriz: true }).partial().extend({ ativa: z.boolean().optional() }),
  success: { status: 200, description: 'Unidade atualizada', schema: UnidadeSchema },
  errors: [404, 409],
  handler: (req) => unidadeService.atualizar(req.validated.params.id, req.validated.body, ctx(req)),
});

// Rotas de produtos.

definirRota(produtosRouter, {
  method: 'get',
  path: '/produtos',
  tag: 'Produtos',
  summary: 'Listar produtos (catálogo da rede)',
  auth: 'publico',
  query: PaginacaoQuery.extend({ categoria: Categoria.optional(), busca: z.string().trim().max(60).optional(), incluirInativos: boolQuery }),
  success: { status: 200, description: 'Página de produtos', schema: pagina(ProdutoSchema) },
  handler: (req) => produtoService.listar(req.validated.query),
});

definirRota(produtosRouter, {
  method: 'get',
  path: '/produtos/{id}',
  tag: 'Produtos',
  summary: 'Consultar produto',
  auth: 'publico',
  params: IdParam,
  success: { status: 200, description: 'Produto', schema: ProdutoSchema },
  errors: [404],
  handler: (req) => produtoService.obter(req.validated.params.id),
});

const ProdutoBody = z.object({
  nome: z.string().trim().min(3).max(100),
  descricao: z.string().trim().max(300).optional(),
  categoria: Categoria,
  preco: Preco,
});

definirRota(produtosRouter, {
  method: 'post',
  path: '/produtos',
  tag: 'Produtos',
  summary: 'Cadastrar produto',
  auth: ['ADMIN'],
  body: ProdutoBody,
  bodyExample: { nome: 'Cartola', descricao: 'Banana frita com queijo coalho, açúcar e canela', categoria: 'SOBREMESAS', preco: 16.5 },
  success: { status: 201, description: 'Produto criado', schema: ProdutoSchema },
  errors: [409],
  handler: (req) => produtoService.criar(req.validated.body, ctx(req)),
});

definirRota(produtosRouter, {
  method: 'patch',
  path: '/produtos/{id}',
  tag: 'Produtos',
  summary: 'Atualizar produto',
  auth: ['ADMIN'],
  params: IdParam,
  body: ProdutoBody.partial().extend({ ativo: z.boolean().optional() }),
  success: { status: 200, description: 'Produto atualizado', schema: ProdutoSchema },
  errors: [404, 409],
  handler: (req) => produtoService.atualizar(req.validated.params.id, req.validated.body, ctx(req)),
});

definirRota(produtosRouter, {
  method: 'delete',
  path: '/produtos/{id}',
  tag: 'Produtos',
  summary: 'Inativar produto (exclusão lógica)',
  auth: ['ADMIN'],
  params: IdParam,
  success: { status: 204, description: 'Produto inativado' },
  errors: [404],
  handler: async (req) => {
    await produtoService.inativar(req.validated.params.id, ctx(req));
  },
});

// Rotas de estoque.

definirRota(estoqueRouter, {
  method: 'get',
  path: '/estoque',
  tag: 'Estoque',
  summary: 'Consultar saldo de estoque da unidade',
  description: 'Funcionários só consultam a própria unidade; ADMIN consulta qualquer unidade.',
  auth: ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA'],
  query: PaginacaoQuery.extend({ unidadeId: z.coerce.number().int().positive(), apenasIndisponiveis: boolQuery }),
  success: {
    status: 200,
    description: 'Saldo por produto',
    schema: pagina(
      z.object({ produtoId: z.number().int(), produto: z.string(), categoria: z.string(), quantidade: z.number().int(), disponivel: z.boolean(), noCardapio: z.boolean(), atualizadoEm: z.string().openapi({ format: 'date-time' }) }),
    ).extend({ unidade: z.object({ id: z.number().int(), nome: z.string() }) }),
  },
  errors: [404],
  handler: (req) => {
    const { unidadeId, ...filtros } = req.validated.query;
    return estoqueService.saldo(unidadeId, ctx(req), filtros);
  },
});

const MovimentacaoSchema = z.object({
  id: z.number().int(),
  unidadeId: z.number().int().optional(),
  produtoId: z.number().int(),
  tipo: z.string().openapi({ example: 'ENTRADA' }),
  quantidade: z.number().int(),
  saldoApos: z.number().int(),
  motivo: z.string().nullable(),
  createdAt: z.string().or(z.date()),
});

definirRota(estoqueRouter, {
  method: 'post',
  path: '/estoque/movimentacoes',
  tag: 'Estoque',
  summary: 'Registrar entrada ou saída de estoque',
  description: 'ENTRADA soma ao saldo (cria o vínculo produto-unidade se não existir). SAIDA não pode deixar o saldo negativo (409 ESTOQUE_INSUFICIENTE).',
  auth: ['ADMIN', 'GERENTE'],
  body: z.object({
    unidadeId: z.number().int().positive(),
    produtoId: z.number().int().positive(),
    tipo: z.enum(TIPOS_MOVIMENTACAO_MANUAL),
    quantidade: z.number().int('Quantidade deve ser inteira').positive('Quantidade deve ser maior que zero').max(10000),
    motivo: z.string().trim().max(200).optional(),
  }),
  bodyExample: { unidadeId: 1, produtoId: 1, tipo: 'ENTRADA', quantidade: 20, motivo: 'Reposição semanal' },
  success: { status: 201, description: 'Movimentação registrada', schema: MovimentacaoSchema },
  errors: [404, 409],
  handler: (req) => estoqueService.movimentar(req.validated.body, ctx(req)),
});

definirRota(estoqueRouter, {
  method: 'get',
  path: '/estoque/movimentacoes',
  tag: 'Estoque',
  summary: 'Histórico de movimentações da unidade',
  auth: ['ADMIN', 'GERENTE'],
  query: PaginacaoQuery.extend({ unidadeId: z.coerce.number().int().positive(), produtoId: z.coerce.number().int().positive().optional() }),
  success: { status: 200, description: 'Página de movimentações', schema: pagina(MovimentacaoSchema.extend({ pedidoId: z.number().int().nullable(), usuarioId: z.number().int().nullable() })) },
  handler: (req) => estoqueService.movimentacoes(req.validated.query, ctx(req)),
});

// Rotas de promoções.

definirRota(promocoesRouter, {
  method: 'get',
  path: '/promocoes',
  tag: 'Promoções',
  summary: 'Listar promoções vigentes',
  auth: 'publico',
  query: PaginacaoQuery.extend({ unidadeId: z.coerce.number().int().positive().optional(), canalPedido: CanalPedidoEnum.optional() }),
  success: { status: 200, description: 'Promoções vigentes', schema: pagina(PromocaoSchema) },
  handler: (req) => promocaoService.listarVigentes(req.validated.query),
});

definirRota(promocoesRouter, {
  method: 'post',
  path: '/promocoes',
  tag: 'Promoções',
  summary: 'Criar promoção/campanha',
  description: 'GERENTE só cria promoções da própria unidade; ADMIN pode criar para a rede toda (unidadeId nulo).',
  auth: ['ADMIN', 'GERENTE'],
  body: z.object({
    codigo: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_-]+$/, 'Use apenas letras, números, _ e -'),
    descricao: z.string().trim().min(3).max(200),
    tipoDesconto: z.enum(TIPOS_DESCONTO),
    valor: z.number().positive().max(10000).multipleOf(0.01, 'Máximo de 2 casas decimais'),
    valorMinimoPedido: z.number().min(0).max(100000).multipleOf(0.01, 'Máximo de 2 casas decimais').optional(),
    unidadeId: z.number().int().positive().nullable().optional(),
    canalPedido: z.enum(CANAIS_PEDIDO).nullable().optional(),
    inicio: DataHoraIso,
    fim: DataHoraIso,
  }),
  bodyExample: { codigo: 'SAOJOAO15', descricao: '15% no São João', tipoDesconto: 'PERCENTUAL', valor: 15, valorMinimoPedido: 30, canalPedido: 'APP', inicio: '2026-06-01T00:00:00Z', fim: '2026-06-30T23:59:59Z' },
  success: { status: 201, description: 'Promoção criada', schema: PromocaoSchema },
  errors: [404, 409],
  handler: (req) => promocaoService.criar(req.validated.body, ctx(req)),
});
