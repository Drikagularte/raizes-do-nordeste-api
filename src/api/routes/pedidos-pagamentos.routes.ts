import { Router } from 'express';
import { auditoriaService, fidelidadeService } from '../../application/services/fidelidade-auditoria.service';
import type { PagamentoService } from '../../application/services/pagamento.service';
import { pedidoService } from '../../application/services/pedido.service';
import { env } from '../../config/env';
import { CANAIS_PEDIDO, FORMAS_PAGAMENTO, SIMULACOES_PAGAMENTO, STATUS_PEDIDO } from '../../domain/shared/enums';
import { UnauthorizedError } from '../../domain/shared/errors';
import { hmacSha256, iguaisEmTempoConstante } from '../../infrastructure/security/tokens';
import { z } from '../docs/registry';
import { ctx, ctxAnonimo } from '../http/contexto';
import { definirRota } from '../http/route';
import { IdempotencyHeader, IdParam, PaginacaoQuery, pagina } from '../schemas/common';
import { CanalPedidoEnum, HistoricoSchema, PagamentoSchema, PedidoSchema, ResultadoPagamentoSchema, StatusPedidoEnum } from '../schemas/dtos';

const listaCanais = CANAIS_PEDIDO.join(', ');
const DataHora = z.string().openapi({ format: 'date-time', example: '2026-02-05T12:00:00.000Z' });

export function criarPedidosPagamentosRouters(pagamentoService: PagamentoService) {
  const pedidosRouter = Router();
  const pagamentosRouter = Router();
  const fidelidadeRouter = Router();
  const auditoriaRouter = Router();

  // Rotas de pedidos.

  definirRota(pedidosRouter, {
    method: 'post',
    path: '/pedidos',
    tag: 'Pedidos',
    summary: 'Criar pedido (fluxo crítico)',
    description: [
      'Valida canal, unidade, itens do cardápio e estoque; calcula subtotal, promoção e resgate de pontos;',
      'reserva o estoque e cria o pedido em AGUARDANDO_PAGAMENTO numa única transação.',
      '- CLIENTE cria pedido para si (clienteId é ignorado/deve ser o próprio) e não pode usar o canal BALCAO.',
      '- ATENDENTE/GERENTE registram pedidos da própria unidade (clienteId opcional).',
      '- Header Idempotency-Key evita pedido duplicado em reenvios (resposta 200 com o pedido original).',
    ].join('\n'),
    auth: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN'],
    headers: IdempotencyHeader,
    body: z.object({
      canalPedido: z.enum(CANAIS_PEDIDO, {
        errorMap: () => ({ message: `canalPedido é obrigatório e deve ser um dos valores: ${listaCanais}` }),
      }),
      unidadeId: z.number({ required_error: 'unidadeId é obrigatório', invalid_type_error: 'unidadeId deve ser numérico' }).int().positive(),
      clienteId: z.number().int().positive().nullable().optional(),
      itens: z
        .array(
          z.object({
            produtoId: z.number({ required_error: 'produtoId é obrigatório' }).int().positive(),
            quantidade: z
              .number({ required_error: 'quantidade é obrigatória', invalid_type_error: 'quantidade deve ser numérica' })
              .int('quantidade deve ser inteira')
              .min(1, 'quantidade deve ser no mínimo 1')
              .max(99, 'quantidade máxima por item é 99'),
          }),
          { required_error: 'itens é obrigatório' },
        )
        .min(1, 'O pedido deve ter ao menos 1 item')
        .max(50, 'Máximo de 50 itens por pedido'),
      formaPagamento: z.enum(FORMAS_PAGAMENTO).default('MOCK'),
      codigoPromocao: z.string().trim().max(30).optional(),
      pontosResgatar: z.number().int().min(0).optional(),
      observacao: z.string().trim().max(200).optional(),
    }),
    bodyExample: { canalPedido: 'TOTEM', unidadeId: 1, itens: [{ produtoId: 1, quantidade: 2 }, { produtoId: 6, quantidade: 1 }], formaPagamento: 'MOCK', codigoPromocao: 'BEMVINDO10' },
    success: {
      status: 201,
      description: 'Pedido criado em AGUARDANDO_PAGAMENTO (200 quando é replay de Idempotency-Key)',
      schema: PedidoSchema,
      example: {
        id: 1, status: 'AGUARDANDO_PAGAMENTO', canalPedido: 'TOTEM', unidade: { id: 1, nome: 'Raízes do Nordeste - Recife (Matriz)' }, clienteId: 6, formaPagamento: 'MOCK',
        itens: [
          { produtoId: 1, nome: 'Tapioca de Carne de Sol com Queijo Coalho', quantidade: 2, precoUnitario: 24.9, subtotal: 49.8 },
          { produtoId: 6, nome: 'Suco de Cajá 500ml', quantidade: 1, precoUnitario: 9.9, subtotal: 9.9 },
        ],
        subtotal: 59.7, desconto: 5.97, total: 53.73, codigoPromocao: 'BEMVINDO10', pontosResgatados: 0, pontosGerados: 0, observacao: null,
        createdAt: '2026-02-05T12:00:00.000Z', updatedAt: '2026-02-05T12:00:00.000Z',
      },
    },
    alternatives: [{ status: 200, description: 'Replay: a Idempotency-Key já foi processada; devolve o pedido original (header Idempotent-Replay: true)', schema: PedidoSchema }],
    errors: [404, 409],
    handler: async (req, res) => {
      const { pedido, replay } = await pedidoService.criar(req.validated.body, ctx(req), req.validated.headers['idempotency-key']);
      if (replay) {
        res.setHeader('Idempotent-Replay', 'true');
        res.status(200).json(pedido);
      } else {
        res.setHeader('Location', `/pedidos/${pedido.id}`);
        res.status(201).json(pedido);
      }
    },
  });

  definirRota(pedidosRouter, {
    method: 'get',
    path: '/pedidos',
    tag: 'Pedidos',
    summary: 'Listar pedidos com filtros (canal, status, unidade)',
    description: 'Escopo automático: CLIENTE vê os próprios pedidos; funcionários, os da sua unidade; ADMIN, todos. Ex.: /pedidos?canalPedido=APP&status=AGUARDANDO_PAGAMENTO',
    auth: [],
    query: PaginacaoQuery.extend({
      canalPedido: CanalPedidoEnum.optional(),
      status: StatusPedidoEnum.optional(),
      unidadeId: z.coerce.number().int().positive().optional(),
      clienteId: z.coerce.number().int().positive().optional(),
    }),
    success: { status: 200, description: 'Página de pedidos', schema: pagina(PedidoSchema) },
    handler: (req) => pedidoService.listar(req.validated.query, ctx(req)),
  });

  definirRota(pedidosRouter, {
    method: 'get',
    path: '/pedidos/{id}',
    tag: 'Pedidos',
    summary: 'Consultar pedido',
    auth: [],
    params: IdParam,
    success: { status: 200, description: 'Pedido', schema: PedidoSchema },
    errors: [404],
    handler: (req) => pedidoService.obter(req.validated.params.id, ctx(req)),
  });

  definirRota(pedidosRouter, {
    method: 'patch',
    path: '/pedidos/{id}/status',
    tag: 'Pedidos',
    summary: 'Atualizar status do pedido (cozinha -> pronto -> entregue)',
    description: [
      'Transições: PAGO->EM_PREPARO e EM_PREPARO->PRONTO (COZINHA/GERENTE/ADMIN); PRONTO->ENTREGUE (ATENDENTE/GERENTE/ADMIN);',
      'CANCELADO exige motivo e segue as regras de cancelamento. PAGO/PAGAMENTO_RECUSADO são definidos apenas pelo fluxo de pagamento.',
    ].join(' '),
    auth: ['COZINHA', 'ATENDENTE', 'GERENTE', 'ADMIN'],
    params: IdParam,
    body: z.object({ status: z.enum(STATUS_PEDIDO), motivo: z.string().trim().min(3).max(200).optional() }),
    bodyExample: { status: 'EM_PREPARO' },
    success: { status: 200, description: 'Status atualizado', schema: PedidoSchema },
    errors: [404, 409],
    handler: (req) => pedidoService.atualizarStatus(req.validated.params.id, req.validated.body.status, req.validated.body.motivo, ctx(req)),
  });

  definirRota(pedidosRouter, {
    method: 'post',
    path: '/pedidos/{id}/cancelamento',
    tag: 'Pedidos',
    summary: 'Cancelar pedido',
    description: 'Cliente cancela apenas antes do pagamento; atendente/gerente/admin até o status PAGO. Devolve o estoque, estorna pontos e pagamento aprovado.',
    auth: [],
    params: IdParam,
    body: z.object({ motivo: z.string({ required_error: 'motivo é obrigatório' }).trim().min(3).max(200) }),
    bodyExample: { motivo: 'Cliente desistiu da compra' },
    success: { status: 200, description: 'Pedido cancelado', schema: PedidoSchema },
    errors: [403, 404, 409],
    handler: (req) => pedidoService.cancelar(req.validated.params.id, req.validated.body.motivo, ctx(req)),
  });

  definirRota(pedidosRouter, {
    method: 'get',
    path: '/pedidos/{id}/historico',
    tag: 'Pedidos',
    summary: 'Histórico de status do pedido (rastreabilidade)',
    auth: [],
    params: IdParam,
    success: { status: 200, description: 'Linha do tempo do pedido', schema: z.array(HistoricoSchema) },
    errors: [404],
    handler: (req) => pedidoService.historico(req.validated.params.id, ctx(req)),
  });

  definirRota(pedidosRouter, {
    method: 'get',
    path: '/pedidos/{id}/pagamentos',
    tag: 'Pagamentos',
    summary: 'Listar tentativas de pagamento do pedido',
    auth: [],
    params: IdParam,
    success: { status: 200, description: 'Pagamentos do pedido', schema: z.array(PagamentoSchema) },
    errors: [404],
    handler: (req) => pagamentoService.listarPorPedido(req.validated.params.id, ctx(req)),
  });

  // Rotas de pagamentos.

  definirRota(pagamentosRouter, {
    method: 'post',
    path: '/pagamentos',
    tag: 'Pagamentos',
    summary: 'Solicitar pagamento ao gateway externo (mock)',
    description: [
      'Envia o pagamento do pedido ao gateway SIMULADO e devolve status + payload de retorno. O valor é sempre o total do pedido.',
      'Campo `simulacao` escolhe o cenário: APROVADO (padrão) -> pedido PAGO; RECUSADO -> pedido PAGAMENTO_RECUSADO (pode tentar de novo, máx. 3);',
      'PENDENTE -> aguarda webhook; INSTAVEL -> falha 1x e aprova no retry automático; INDISPONIVEL -> 502 após retries, pedido segue AGUARDANDO_PAGAMENTO.',
    ].join(' '),
    auth: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN'],
    headers: IdempotencyHeader,
    body: z.object({
      pedidoId: z.number({ required_error: 'pedidoId é obrigatório' }).int().positive(),
      simulacao: z.enum(SIMULACOES_PAGAMENTO).optional().openapi({ description: 'Somente ambiente de demonstração (gateway mock)' }),
    }),
    bodyExample: { pedidoId: 1, simulacao: 'APROVADO' },
    success: {
      status: 201,
      description: 'Tentativa de pagamento processada (ver pagamento.status). 200 em replay de Idempotency-Key.',
      schema: ResultadoPagamentoSchema,
      example: {
        mensagem: 'Pagamento aprovado. Pedido enviado para a cozinha.',
        pagamento: {
          id: 1, pedidoId: 1, valor: 53.73, formaPagamento: 'MOCK', status: 'APROVADO', provedor: 'MOCK_GATEWAY', transacaoExternaId: 'mock_ad4fc04b-39f4-449c-b4b1-ee00bd377d17', motivoRecusa: null,
          gateway: { transacaoId: 'mock_ad4fc04b-39f4-449c-b4b1-ee00bd377d17', status: 'APROVADO', codigoRetorno: '00', mensagem: 'Transação aprovada.', processadoEm: '2026-02-05T12:00:01.000Z', tentativasGateway: 1 },
          createdAt: '2026-02-05T12:00:01.000Z', updatedAt: '2026-02-05T12:00:01.000Z',
        },
        pedido: { id: 1, status: 'PAGO' },
      },
    },
    alternatives: [{ status: 200, description: 'Replay: a Idempotency-Key já foi processada; devolve o resultado original (header Idempotent-Replay: true)', schema: ResultadoPagamentoSchema }],
    errors: [404, 409, 502],
    handler: async (req, res) => {
      const resultado = await pagamentoService.solicitar(req.validated.body, ctx(req), req.validated.headers['idempotency-key']);
      const { replay, ...corpo } = resultado;
      if (replay) res.setHeader('Idempotent-Replay', 'true');
      res.status(replay ? 200 : 201).json(corpo);
    },
  });

  definirRota(pagamentosRouter, {
    method: 'post',
    path: '/pagamentos/webhook',
    tag: 'Pagamentos',
    summary: 'Webhook do gateway (confirmação assíncrona de pagamento PENDENTE)',
    description:
      'Chamado pelo provedor. Autenticado por assinatura: header X-Webhook-Signature = HMAC-SHA256(corpo bruto, PAYMENT_WEBHOOK_SECRET) em hexadecimal. Idempotente.',
    auth: 'publico',
    headers: z.object({ 'x-webhook-signature': z.string().openapi({ description: 'HMAC-SHA256 hex do corpo' }) }),
    extraMiddlewares: [
      (req, _res, next) => {
        const assinatura = req.header('x-webhook-signature') ?? '';
        const esperado = hmacSha256(req.rawBody?.toString('utf8') ?? '', env.PAYMENT_WEBHOOK_SECRET);
        if (!iguaisEmTempoConstante(assinatura, esperado)) {
          return next(new UnauthorizedError('Assinatura do webhook inválida.', 'ASSINATURA_INVALIDA'));
        }
        next();
      },
    ],
    body: z.object({ transacaoExternaId: z.string().min(5), status: z.enum(['APROVADO', 'RECUSADO']), mensagem: z.string().max(200).optional() }),
    bodyExample: { transacaoExternaId: 'mock_7d0c...', status: 'APROVADO' },
    success: { status: 200, description: 'Notificação processada', schema: ResultadoPagamentoSchema },
    errors: [401, 404],
    handler: (req) => pagamentoService.processarWebhook(req.validated.body, ctxAnonimo(req)),
  });

  definirRota(pagamentosRouter, {
    method: 'get',
    path: '/pagamentos/{id}',
    tag: 'Pagamentos',
    summary: 'Consultar pagamento',
    auth: [],
    params: IdParam,
    success: { status: 200, description: 'Pagamento', schema: PagamentoSchema },
    errors: [404],
    handler: (req) => pagamentoService.obter(req.validated.params.id, ctx(req)),
  });

  // Rotas de fidelidade.

  definirRota(fidelidadeRouter, {
    method: 'get',
    path: '/fidelidade/saldo',
    tag: 'Fidelidade',
    summary: 'Saldo de pontos e regras do programa',
    auth: ['CLIENTE'],
    success: {
      status: 200,
      description: 'Saldo',
      schema: z.object({ saldoPontos: z.number().int(), equivalenteEmReais: z.number(), consentimentoFidelidade: z.boolean(), regras: z.record(z.unknown()) }),
    },
    handler: (req) => fidelidadeService.saldo(req.usuario!.id),
  });

  definirRota(fidelidadeRouter, {
    method: 'get',
    path: '/fidelidade/extrato',
    tag: 'Fidelidade',
    summary: 'Extrato de pontos (acúmulos, resgates e estornos)',
    auth: ['CLIENTE'],
    query: PaginacaoQuery,
    success: {
      status: 200,
      description: 'Página do extrato',
      schema: pagina(z.object({ id: z.number().int(), tipo: z.string(), pontos: z.number().int(), saldoApos: z.number().int(), pedidoId: z.number().int().nullable(), descricao: z.string(), createdAt: DataHora })),
    },
    handler: (req) => fidelidadeService.extrato(req.usuario!.id, req.validated.query),
  });

  // Rotas de auditoria.

  definirRota(auditoriaRouter, {
    method: 'get',
    path: '/auditoria',
    tag: 'Auditoria',
    summary: 'Consultar trilha de auditoria',
    description: 'Ações sensíveis registradas: login, criação/cancelamento/mudança de status de pedido, pagamentos, estoque, acesso/exportação/anonimização de dados pessoais, consentimentos.',
    auth: ['ADMIN'],
    query: PaginacaoQuery.extend({
      acao: z.string().trim().max(60).optional().openapi({ example: 'PEDIDO_STATUS_ALTERADO' }),
      entidade: z.string().trim().max(40).optional().openapi({ example: 'Pedido' }),
      entidadeId: z.string().trim().max(40).optional(),
      usuarioId: z.coerce.number().int().positive().optional(),
    }),
    success: {
      status: 200,
      description: 'Página de registros',
      schema: pagina(
        z.object({
          id: z.number().int(),
          acao: z.string(),
          entidade: z.string(),
          entidadeId: z.string().nullable(),
          usuarioId: z.number().int().nullable(),
          perfil: z.string().nullable(),
          detalhes: z.record(z.unknown()).nullable(),
          ip: z.string().nullable(),
          requestId: z.string().nullable(),
          createdAt: DataHora,
        }),
      ),
    },
    handler: (req) => auditoriaService.listar(req.validated.query),
  });

  return { pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter };
}
