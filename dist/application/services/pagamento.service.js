"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_TENTATIVAS_PAGAMENTO = void 0;
exports.criarPagamentoService = criarPagamentoService;
const node_crypto_1 = __importDefault(require("node:crypto"));
const fidelidade_1 = require("../../domain/fidelidade/fidelidade");
const status_pedido_1 = require("../../domain/pedido/status-pedido");
const errors_1 = require("../../domain/shared/errors");
const money_1 = require("../../domain/shared/money");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const contexto_1 = require("../contexto");
const mappers_1 = require("../mappers");
const payment_gateway_1 = require("../ports/payment-gateway");
const pedido_service_1 = require("./pedido.service");
exports.MAX_TENTATIVAS_PAGAMENTO = 3;
const MENSAGENS = {
    APROVADO: 'Pagamento aprovado. Pedido enviado para a cozinha.',
    RECUSADO: 'Pagamento recusado pelo provedor. Tente outra forma de pagamento.',
    PENDENTE: 'Pagamento em processamento. O status será atualizado quando o provedor confirmar.',
};
/**
 * Caso de uso "Solicitar Pagamento" (integração com gateway externo simulado).
 * O pagamento é uma entidade desacoplada do pedido (1 pedido : N tentativas).
 */
function criarPagamentoService(gateway) {
    /**
     * Aplica o retorno do gateway ao pagamento e ao pedido, numa única transação.
     * Retorna false quando o pagamento já não estava PENDENTE (notificação duplicada ou
     * concorrente): a primeira escrita é condicional, então só uma execução "vence".
     */
    async function aplicarResultado(pagamento, resposta, ctx) {
        const payloadRetorno = JSON.stringify(resposta);
        return prisma_1.prisma.$transaction(async (tx) => {
            const dadosPagamento = {
                payloadRetorno,
                transacaoExternaId: resposta.transacaoId ?? pagamento.transacaoExternaId,
            };
            const reivindicado = await tx.pagamento.updateMany({
                where: { id: pagamento.id, status: 'PENDENTE' },
                data: { payloadRetorno, transacaoExternaId: resposta.transacaoId ?? pagamento.transacaoExternaId },
            });
            if (reivindicado.count === 0)
                return false;
            const pedido = await tx.pedido.findUniqueOrThrow({ where: { id: pagamento.pedidoId }, include: { cliente: true } });
            if (resposta.status === 'APROVADO') {
                if (!status_pedido_1.STATUS_PAGAVEIS.includes(pedido.status)) {
                    // Ex.: confirmação tardia (webhook) de um pedido já cancelado -> estorna.
                    await tx.pagamento.update({ where: { id: pagamento.id }, data: { ...dadosPagamento, status: 'ESTORNADO', motivoRecusa: `Pedido em ${pedido.status}; valor estornado.` } });
                    await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PAGAMENTO_ESTORNADO', entidade: 'Pagamento', entidadeId: pagamento.id, detalhes: { pedidoId: pedido.id, statusPedido: pedido.status } }, tx);
                    return true;
                }
                (0, status_pedido_1.validarTransicao)(pedido.status, 'PAGO', 'SISTEMA');
                await tx.pagamento.update({ where: { id: pagamento.id }, data: { ...dadosPagamento, status: 'APROVADO', motivoRecusa: null } });
                // Fidelidade: pontos só para cliente identificado que consentiu (LGPD).
                let pontosGerados = 0;
                if (pedido.cliente && pedido.cliente.consentimentoFidelidade && pedido.cliente.ativo) {
                    pontosGerados = (0, fidelidade_1.calcularPontosGanhos)((0, money_1.toCents)(pedido.total));
                    if (pontosGerados > 0) {
                        const cliente = await tx.usuario.update({ where: { id: pedido.cliente.id }, data: { saldoPontos: { increment: pontosGerados } } });
                        await tx.transacaoFidelidade.create({
                            data: { usuarioId: cliente.id, pedidoId: pedido.id, tipo: 'ACUMULO', pontos: pontosGerados, saldoApos: cliente.saldoPontos, descricao: `Pontos do pedido ${pedido.id}` },
                        });
                    }
                }
                await (0, pedido_service_1.aplicarStatus)(tx, pedido.id, pedido.status, 'PAGO', ctx.usuario?.id ?? null, `Pagamento ${pagamento.id} aprovado`, { pontosGerados });
                await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PAGAMENTO_APROVADO', entidade: 'Pagamento', entidadeId: pagamento.id, detalhes: { pedidoId: pedido.id, valor: Number(pagamento.valor), pontosGerados } }, tx);
            }
            else if (resposta.status === 'RECUSADO') {
                await tx.pagamento.update({ where: { id: pagamento.id }, data: { ...dadosPagamento, status: 'RECUSADO', motivoRecusa: resposta.mensagem } });
                if (pedido.status === 'AGUARDANDO_PAGAMENTO') {
                    await (0, pedido_service_1.aplicarStatus)(tx, pedido.id, pedido.status, 'PAGAMENTO_RECUSADO', ctx.usuario?.id ?? null, resposta.mensagem);
                }
                await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PAGAMENTO_RECUSADO', entidade: 'Pagamento', entidadeId: pagamento.id, detalhes: { pedidoId: pedido.id, codigoRetorno: resposta.codigoRetorno } }, tx);
            }
            else {
                await tx.pagamento.update({ where: { id: pagamento.id }, data: { ...dadosPagamento, status: 'PENDENTE' } });
                if (pedido.status === 'PAGAMENTO_RECUSADO') {
                    await (0, pedido_service_1.aplicarStatus)(tx, pedido.id, pedido.status, 'AGUARDANDO_PAGAMENTO', ctx.usuario?.id ?? null, 'Nova tentativa de pagamento em processamento');
                }
            }
            return true;
        });
    }
    async function montarResposta(pagamentoId) {
        const pagamento = await prisma_1.prisma.pagamento.findUniqueOrThrow({ where: { id: pagamentoId }, include: { pedido: { select: { id: true, status: true, total: true } } } });
        return {
            mensagem: MENSAGENS[pagamento.status] ?? 'Pagamento registrado.',
            pagamento: (0, mappers_1.pagamentoDto)(pagamento),
            pedido: { id: pagamento.pedido.id, status: pagamento.pedido.status },
        };
    }
    return {
        async solicitar(input, ctx, idempotencyKey) {
            if (idempotencyKey) {
                const existente = await prisma_1.prisma.pagamento.findUnique({ where: { idempotencyKey } });
                if (existente) {
                    // Só quem tem acesso ao pedido pode ver o resultado guardado (404 para terceiros).
                    await (0, pedido_service_1.buscarPedidoAcessivel)(existente.pedidoId, ctx.usuario);
                    if (existente.pedidoId !== input.pedidoId) {
                        throw new errors_1.ConflictError('IDEMPOTENCY_KEY_EM_USO', 'Esta Idempotency-Key já foi usada para outro pedido.');
                    }
                    return { ...(await montarResposta(existente.id)), replay: true };
                }
            }
            const pedido = await (0, pedido_service_1.buscarPedidoAcessivel)(input.pedidoId, ctx.usuario);
            // O valor SEMPRE vem do pedido persistido, nunca do cliente.
            const chave = idempotencyKey ?? `pag-${pedido.id}-${node_crypto_1.default.randomUUID()}`;
            const payloadEnvio = {
                referencia: `PEDIDO-${pedido.id}`,
                valor: Number(pedido.total),
                moeda: 'BRL',
                formaPagamento: pedido.formaPagamento,
                canalPedido: pedido.canalPedido,
                simulacao: input.simulacao ?? 'APROVADO',
            };
            // Verificações + criação numa transação que começa com uma escrita no pedido:
            // isso serializa solicitações simultâneas do mesmo pedido (a segunda enxerga o
            // pagamento PENDENTE da primeira e recebe 409), evitando cobrança em dobro.
            const pagamento = await prisma_1.prisma.$transaction(async (tx) => {
                const trava = await tx.pedido.updateMany({ where: { id: pedido.id, status: { in: [...status_pedido_1.STATUS_PAGAVEIS] } }, data: { updatedAt: new Date() } });
                if (trava.count === 0) {
                    const atual = await tx.pedido.findUniqueOrThrow({ where: { id: pedido.id } });
                    throw new errors_1.ConflictError('PEDIDO_NAO_PAGAVEL', `Pedido com status ${atual.status} não aceita pagamento.`, [
                        { field: 'pedidoId', issue: `Status atual: ${atual.status}` },
                    ]);
                }
                const anteriores = await tx.pagamento.findMany({ where: { pedidoId: pedido.id } });
                if (anteriores.some((p) => p.status === 'PENDENTE')) {
                    throw new errors_1.ConflictError('PAGAMENTO_EM_PROCESSAMENTO', 'Já existe um pagamento em processamento para este pedido.');
                }
                if (anteriores.filter((p) => p.status === 'RECUSADO').length >= exports.MAX_TENTATIVAS_PAGAMENTO) {
                    throw new errors_1.ConflictError('LIMITE_TENTATIVAS_PAGAMENTO', `Limite de ${exports.MAX_TENTATIVAS_PAGAMENTO} tentativas recusadas atingido. Cancele o pedido ou procure o atendimento.`);
                }
                return tx.pagamento.create({
                    data: {
                        pedidoId: pedido.id,
                        valor: pedido.total,
                        formaPagamento: pedido.formaPagamento,
                        status: 'PENDENTE',
                        tentativas: anteriores.length + 1,
                        payloadEnvio: JSON.stringify(payloadEnvio),
                        idempotencyKey: idempotencyKey ?? null,
                    },
                });
            });
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PAGAMENTO_SOLICITADO', entidade: 'Pagamento', entidadeId: pagamento.id, detalhes: { pedidoId: pedido.id, valor: payloadEnvio.valor } });
            let resposta;
            try {
                resposta = await gateway.autorizar({
                    pagamentoId: pagamento.id,
                    pedidoId: pedido.id,
                    valorCents: (0, money_1.toCents)(pedido.total),
                    formaPagamento: pedido.formaPagamento,
                    idempotencyKey: chave,
                    simulacao: input.simulacao,
                });
            }
            catch (err) {
                // Tolerância a falhas: registra o erro, mantém o pedido aguardando e permite nova tentativa.
                const motivo = err instanceof Error ? err.message : 'Erro desconhecido';
                const tentativas = err instanceof payment_gateway_1.GatewayTransientError ? err.tentativas : 1;
                await prisma_1.prisma.pagamento.update({
                    where: { id: pagamento.id },
                    // A chave de idempotência é liberada: o cliente pode repetir a MESMA requisição
                    // (mesma Idempotency-Key) depois de uma falha de comunicação.
                    data: { status: 'ERRO', idempotencyKey: null, motivoRecusa: motivo, payloadRetorno: JSON.stringify({ erro: motivo, tentativasGateway: tentativas }) },
                });
                await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PAGAMENTO_ERRO', entidade: 'Pagamento', entidadeId: pagamento.id, detalhes: { pedidoId: pedido.id, motivo, tentativas } });
                throw new errors_1.GatewayError('GATEWAY_PAGAMENTO_INDISPONIVEL', 'O serviço de pagamento está indisponível no momento. O pedido mantém o status atual e pode ser pago em nova tentativa.', [
                    { field: 'pagamentoId', issue: String(pagamento.id) },
                    { field: 'pedidoStatus', issue: pedido.status },
                ]);
            }
            try {
                await aplicarResultado(pagamento, resposta, ctx);
            }
            catch (err) {
                // Se o pedido mudou durante a chamada ao gateway (ex.: cancelado), o pagamento não
                // fica "preso" em PENDENTE: aprovado vira ESTORNADO; demais casos, ERRO.
                await prisma_1.prisma.pagamento.update({
                    where: { id: pagamento.id },
                    data: {
                        status: resposta.status === 'APROVADO' ? 'ESTORNADO' : 'ERRO',
                        transacaoExternaId: resposta.transacaoId,
                        payloadRetorno: JSON.stringify(resposta),
                        motivoRecusa: 'Pedido alterado durante o processamento do pagamento.',
                    },
                });
                throw err;
            }
            return { ...(await montarResposta(pagamento.id)), replay: false };
        },
        /**
         * Callback assíncrono do provedor (fluxo PENDENTE). A autenticidade é garantida
         * pela assinatura HMAC verificada na camada API. Processamento idempotente:
         * notificações repetidas de um pagamento já finalizado são ignoradas.
         */
        async processarWebhook(input, ctx) {
            const pagamento = await prisma_1.prisma.pagamento.findUnique({ where: { transacaoExternaId: input.transacaoExternaId } });
            if (!pagamento)
                throw new errors_1.NotFoundError('PAGAMENTO_NAO_ENCONTRADO', 'Transação não encontrada.', [{ field: 'transacaoExternaId', issue: 'Inexistente.' }]);
            if (pagamento.status !== 'PENDENTE') {
                return { ...(await montarResposta(pagamento.id)), mensagem: 'Notificação já processada anteriormente (idempotente).' };
            }
            const processado = await aplicarResultado(pagamento, {
                status: input.status,
                codigoRetorno: input.status === 'APROVADO' ? '00' : '05',
                mensagem: input.mensagem ?? (input.status === 'APROVADO' ? 'Transação aprovada (webhook).' : 'Transação recusada (webhook).'),
                transacaoId: input.transacaoExternaId,
                processadoEm: new Date().toISOString(),
            }, ctx);
            if (!processado) {
                return { ...(await montarResposta(pagamento.id)), mensagem: 'Notificação já processada anteriormente (idempotente).' };
            }
            return montarResposta(pagamento.id);
        },
        async obter(id, ctx) {
            const pagamento = await prisma_1.prisma.pagamento.findUnique({ where: { id } });
            if (!pagamento)
                throw new errors_1.NotFoundError('PAGAMENTO_NAO_ENCONTRADO', 'Pagamento não encontrado.');
            await (0, pedido_service_1.buscarPedidoAcessivel)(pagamento.pedidoId, ctx.usuario).catch(() => {
                throw new errors_1.NotFoundError('PAGAMENTO_NAO_ENCONTRADO', 'Pagamento não encontrado.');
            });
            return (0, mappers_1.pagamentoDto)(pagamento);
        },
        async listarPorPedido(pedidoId, ctx) {
            await (0, pedido_service_1.buscarPedidoAcessivel)(pedidoId, ctx.usuario);
            const pagamentos = await prisma_1.prisma.pagamento.findMany({ where: { pedidoId }, orderBy: { id: 'asc' } });
            return pagamentos.map(mappers_1.pagamentoDto);
        },
    };
}
//# sourceMappingURL=pagamento.service.js.map