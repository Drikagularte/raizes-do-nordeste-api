"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.criarPedidosPagamentosRouters = criarPedidosPagamentosRouters;
const express_1 = require("express");
const fidelidade_auditoria_service_1 = require("../../application/services/fidelidade-auditoria.service");
const pedido_service_1 = require("../../application/services/pedido.service");
const env_1 = require("../../config/env");
const enums_1 = require("../../domain/shared/enums");
const errors_1 = require("../../domain/shared/errors");
const tokens_1 = require("../../infrastructure/security/tokens");
const registry_1 = require("../docs/registry");
const contexto_1 = require("../http/contexto");
const route_1 = require("../http/route");
const common_1 = require("../schemas/common");
const dtos_1 = require("../schemas/dtos");
const listaCanais = enums_1.CANAIS_PEDIDO.join(', ');
const DataHora = registry_1.z.string().openapi({ format: 'date-time', example: '2026-02-05T12:00:00.000Z' });
function criarPedidosPagamentosRouters(pagamentoService) {
    const pedidosRouter = (0, express_1.Router)();
    const pagamentosRouter = (0, express_1.Router)();
    const fidelidadeRouter = (0, express_1.Router)();
    const auditoriaRouter = (0, express_1.Router)();
    // ---------------------------------------------------------------- /pedidos
    (0, route_1.definirRota)(pedidosRouter, {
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
        headers: common_1.IdempotencyHeader,
        body: registry_1.z.object({
            canalPedido: registry_1.z.enum(enums_1.CANAIS_PEDIDO, {
                errorMap: () => ({ message: `canalPedido é obrigatório e deve ser um dos valores: ${listaCanais}` }),
            }),
            unidadeId: registry_1.z.number({ required_error: 'unidadeId é obrigatório', invalid_type_error: 'unidadeId deve ser numérico' }).int().positive(),
            clienteId: registry_1.z.number().int().positive().nullable().optional(),
            itens: registry_1.z
                .array(registry_1.z.object({
                produtoId: registry_1.z.number({ required_error: 'produtoId é obrigatório' }).int().positive(),
                quantidade: registry_1.z
                    .number({ required_error: 'quantidade é obrigatória', invalid_type_error: 'quantidade deve ser numérica' })
                    .int('quantidade deve ser inteira')
                    .min(1, 'quantidade deve ser no mínimo 1')
                    .max(99, 'quantidade máxima por item é 99'),
            }), { required_error: 'itens é obrigatório' })
                .min(1, 'O pedido deve ter ao menos 1 item')
                .max(50, 'Máximo de 50 itens por pedido'),
            formaPagamento: registry_1.z.enum(enums_1.FORMAS_PAGAMENTO).default('MOCK'),
            codigoPromocao: registry_1.z.string().trim().max(30).optional(),
            pontosResgatar: registry_1.z.number().int().min(0).optional(),
            observacao: registry_1.z.string().trim().max(200).optional(),
        }),
        bodyExample: { canalPedido: 'TOTEM', unidadeId: 1, itens: [{ produtoId: 1, quantidade: 2 }, { produtoId: 6, quantidade: 1 }], formaPagamento: 'MOCK', codigoPromocao: 'BEMVINDO10' },
        success: {
            status: 201,
            description: 'Pedido criado em AGUARDANDO_PAGAMENTO (200 quando é replay de Idempotency-Key)',
            schema: dtos_1.PedidoSchema,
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
        alternatives: [{ status: 200, description: 'Replay: a Idempotency-Key já foi processada; devolve o pedido original (header Idempotent-Replay: true)', schema: dtos_1.PedidoSchema }],
        errors: [404, 409],
        handler: async (req, res) => {
            const { pedido, replay } = await pedido_service_1.pedidoService.criar(req.validated.body, (0, contexto_1.ctx)(req), req.validated.headers['idempotency-key']);
            if (replay) {
                res.setHeader('Idempotent-Replay', 'true');
                res.status(200).json(pedido);
            }
            else {
                res.setHeader('Location', `/pedidos/${pedido.id}`);
                res.status(201).json(pedido);
            }
        },
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'get',
        path: '/pedidos',
        tag: 'Pedidos',
        summary: 'Listar pedidos com filtros (canal, status, unidade)',
        description: 'Escopo automático: CLIENTE vê os próprios pedidos; funcionários, os da sua unidade; ADMIN, todos. Ex.: /pedidos?canalPedido=APP&status=AGUARDANDO_PAGAMENTO',
        auth: [],
        query: common_1.PaginacaoQuery.extend({
            canalPedido: dtos_1.CanalPedidoEnum.optional(),
            status: dtos_1.StatusPedidoEnum.optional(),
            unidadeId: registry_1.z.coerce.number().int().positive().optional(),
            clienteId: registry_1.z.coerce.number().int().positive().optional(),
        }),
        success: { status: 200, description: 'Página de pedidos', schema: (0, common_1.pagina)(dtos_1.PedidoSchema) },
        handler: (req) => pedido_service_1.pedidoService.listar(req.validated.query, (0, contexto_1.ctx)(req)),
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'get',
        path: '/pedidos/{id}',
        tag: 'Pedidos',
        summary: 'Consultar pedido',
        auth: [],
        params: common_1.IdParam,
        success: { status: 200, description: 'Pedido', schema: dtos_1.PedidoSchema },
        errors: [404],
        handler: (req) => pedido_service_1.pedidoService.obter(req.validated.params.id, (0, contexto_1.ctx)(req)),
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'patch',
        path: '/pedidos/{id}/status',
        tag: 'Pedidos',
        summary: 'Atualizar status do pedido (cozinha -> pronto -> entregue)',
        description: [
            'Transições: PAGO->EM_PREPARO e EM_PREPARO->PRONTO (COZINHA/GERENTE/ADMIN); PRONTO->ENTREGUE (ATENDENTE/GERENTE/ADMIN);',
            'CANCELADO exige motivo e segue as regras de cancelamento. PAGO/PAGAMENTO_RECUSADO são definidos apenas pelo fluxo de pagamento.',
        ].join(' '),
        auth: ['COZINHA', 'ATENDENTE', 'GERENTE', 'ADMIN'],
        params: common_1.IdParam,
        body: registry_1.z.object({ status: registry_1.z.enum(enums_1.STATUS_PEDIDO), motivo: registry_1.z.string().trim().min(3).max(200).optional() }),
        bodyExample: { status: 'EM_PREPARO' },
        success: { status: 200, description: 'Status atualizado', schema: dtos_1.PedidoSchema },
        errors: [404, 409],
        handler: (req) => pedido_service_1.pedidoService.atualizarStatus(req.validated.params.id, req.validated.body.status, req.validated.body.motivo, (0, contexto_1.ctx)(req)),
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'post',
        path: '/pedidos/{id}/cancelamento',
        tag: 'Pedidos',
        summary: 'Cancelar pedido',
        description: 'Cliente cancela apenas antes do pagamento; atendente/gerente/admin até o status PAGO. Devolve o estoque, estorna pontos e pagamento aprovado.',
        auth: [],
        params: common_1.IdParam,
        body: registry_1.z.object({ motivo: registry_1.z.string({ required_error: 'motivo é obrigatório' }).trim().min(3).max(200) }),
        bodyExample: { motivo: 'Cliente desistiu da compra' },
        success: { status: 200, description: 'Pedido cancelado', schema: dtos_1.PedidoSchema },
        errors: [403, 404, 409],
        handler: (req) => pedido_service_1.pedidoService.cancelar(req.validated.params.id, req.validated.body.motivo, (0, contexto_1.ctx)(req)),
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'get',
        path: '/pedidos/{id}/historico',
        tag: 'Pedidos',
        summary: 'Histórico de status do pedido (rastreabilidade)',
        auth: [],
        params: common_1.IdParam,
        success: { status: 200, description: 'Linha do tempo do pedido', schema: registry_1.z.array(dtos_1.HistoricoSchema) },
        errors: [404],
        handler: (req) => pedido_service_1.pedidoService.historico(req.validated.params.id, (0, contexto_1.ctx)(req)),
    });
    (0, route_1.definirRota)(pedidosRouter, {
        method: 'get',
        path: '/pedidos/{id}/pagamentos',
        tag: 'Pagamentos',
        summary: 'Listar tentativas de pagamento do pedido',
        auth: [],
        params: common_1.IdParam,
        success: { status: 200, description: 'Pagamentos do pedido', schema: registry_1.z.array(dtos_1.PagamentoSchema) },
        errors: [404],
        handler: (req) => pagamentoService.listarPorPedido(req.validated.params.id, (0, contexto_1.ctx)(req)),
    });
    // ---------------------------------------------------------------- /pagamentos
    (0, route_1.definirRota)(pagamentosRouter, {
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
        headers: common_1.IdempotencyHeader,
        body: registry_1.z.object({
            pedidoId: registry_1.z.number({ required_error: 'pedidoId é obrigatório' }).int().positive(),
            simulacao: registry_1.z.enum(enums_1.SIMULACOES_PAGAMENTO).optional().openapi({ description: 'Somente ambiente de demonstração (gateway mock)' }),
        }),
        bodyExample: { pedidoId: 1, simulacao: 'APROVADO' },
        success: {
            status: 201,
            description: 'Tentativa de pagamento processada (ver pagamento.status). 200 em replay de Idempotency-Key.',
            schema: dtos_1.ResultadoPagamentoSchema,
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
        alternatives: [{ status: 200, description: 'Replay: a Idempotency-Key já foi processada; devolve o resultado original (header Idempotent-Replay: true)', schema: dtos_1.ResultadoPagamentoSchema }],
        errors: [404, 409, 502],
        handler: async (req, res) => {
            const resultado = await pagamentoService.solicitar(req.validated.body, (0, contexto_1.ctx)(req), req.validated.headers['idempotency-key']);
            const { replay, ...corpo } = resultado;
            if (replay)
                res.setHeader('Idempotent-Replay', 'true');
            res.status(replay ? 200 : 201).json(corpo);
        },
    });
    (0, route_1.definirRota)(pagamentosRouter, {
        method: 'post',
        path: '/pagamentos/webhook',
        tag: 'Pagamentos',
        summary: 'Webhook do gateway (confirmação assíncrona de pagamento PENDENTE)',
        description: 'Chamado pelo provedor. Autenticado por assinatura: header X-Webhook-Signature = HMAC-SHA256(corpo bruto, PAYMENT_WEBHOOK_SECRET) em hexadecimal. Idempotente.',
        auth: 'publico',
        headers: registry_1.z.object({ 'x-webhook-signature': registry_1.z.string().openapi({ description: 'HMAC-SHA256 hex do corpo' }) }),
        extraMiddlewares: [
            (req, _res, next) => {
                const assinatura = req.header('x-webhook-signature') ?? '';
                const esperado = (0, tokens_1.hmacSha256)(req.rawBody?.toString('utf8') ?? '', env_1.env.PAYMENT_WEBHOOK_SECRET);
                if (!(0, tokens_1.iguaisEmTempoConstante)(assinatura, esperado)) {
                    return next(new errors_1.UnauthorizedError('Assinatura do webhook inválida.', 'ASSINATURA_INVALIDA'));
                }
                next();
            },
        ],
        body: registry_1.z.object({ transacaoExternaId: registry_1.z.string().min(5), status: registry_1.z.enum(['APROVADO', 'RECUSADO']), mensagem: registry_1.z.string().max(200).optional() }),
        bodyExample: { transacaoExternaId: 'mock_7d0c...', status: 'APROVADO' },
        success: { status: 200, description: 'Notificação processada', schema: dtos_1.ResultadoPagamentoSchema },
        errors: [401, 404],
        handler: (req) => pagamentoService.processarWebhook(req.validated.body, (0, contexto_1.ctxAnonimo)(req)),
    });
    (0, route_1.definirRota)(pagamentosRouter, {
        method: 'get',
        path: '/pagamentos/{id}',
        tag: 'Pagamentos',
        summary: 'Consultar pagamento',
        auth: [],
        params: common_1.IdParam,
        success: { status: 200, description: 'Pagamento', schema: dtos_1.PagamentoSchema },
        errors: [404],
        handler: (req) => pagamentoService.obter(req.validated.params.id, (0, contexto_1.ctx)(req)),
    });
    // ---------------------------------------------------------------- /fidelidade
    (0, route_1.definirRota)(fidelidadeRouter, {
        method: 'get',
        path: '/fidelidade/saldo',
        tag: 'Fidelidade',
        summary: 'Saldo de pontos e regras do programa',
        auth: ['CLIENTE'],
        success: {
            status: 200,
            description: 'Saldo',
            schema: registry_1.z.object({ saldoPontos: registry_1.z.number().int(), equivalenteEmReais: registry_1.z.number(), consentimentoFidelidade: registry_1.z.boolean(), regras: registry_1.z.record(registry_1.z.unknown()) }),
        },
        handler: (req) => fidelidade_auditoria_service_1.fidelidadeService.saldo(req.usuario.id),
    });
    (0, route_1.definirRota)(fidelidadeRouter, {
        method: 'get',
        path: '/fidelidade/extrato',
        tag: 'Fidelidade',
        summary: 'Extrato de pontos (acúmulos, resgates e estornos)',
        auth: ['CLIENTE'],
        query: common_1.PaginacaoQuery,
        success: {
            status: 200,
            description: 'Página do extrato',
            schema: (0, common_1.pagina)(registry_1.z.object({ id: registry_1.z.number().int(), tipo: registry_1.z.string(), pontos: registry_1.z.number().int(), saldoApos: registry_1.z.number().int(), pedidoId: registry_1.z.number().int().nullable(), descricao: registry_1.z.string(), createdAt: DataHora })),
        },
        handler: (req) => fidelidade_auditoria_service_1.fidelidadeService.extrato(req.usuario.id, req.validated.query),
    });
    // ---------------------------------------------------------------- /auditoria
    (0, route_1.definirRota)(auditoriaRouter, {
        method: 'get',
        path: '/auditoria',
        tag: 'Auditoria',
        summary: 'Consultar trilha de auditoria',
        description: 'Ações sensíveis registradas: login, criação/cancelamento/mudança de status de pedido, pagamentos, estoque, acesso/exportação/anonimização de dados pessoais, consentimentos.',
        auth: ['ADMIN'],
        query: common_1.PaginacaoQuery.extend({
            acao: registry_1.z.string().trim().max(60).optional().openapi({ example: 'PEDIDO_STATUS_ALTERADO' }),
            entidade: registry_1.z.string().trim().max(40).optional().openapi({ example: 'Pedido' }),
            entidadeId: registry_1.z.string().trim().max(40).optional(),
            usuarioId: registry_1.z.coerce.number().int().positive().optional(),
        }),
        success: {
            status: 200,
            description: 'Página de registros',
            schema: (0, common_1.pagina)(registry_1.z.object({
                id: registry_1.z.number().int(),
                acao: registry_1.z.string(),
                entidade: registry_1.z.string(),
                entidadeId: registry_1.z.string().nullable(),
                usuarioId: registry_1.z.number().int().nullable(),
                perfil: registry_1.z.string().nullable(),
                detalhes: registry_1.z.record(registry_1.z.unknown()).nullable(),
                ip: registry_1.z.string().nullable(),
                requestId: registry_1.z.string().nullable(),
                createdAt: DataHora,
            })),
        },
        handler: (req) => fidelidade_auditoria_service_1.auditoriaService.listar(req.validated.query),
    });
    return { pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter };
}
//# sourceMappingURL=pedidos-pagamentos.routes.js.map