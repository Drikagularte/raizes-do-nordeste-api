"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pedidoService = void 0;
exports.buscarPedidoAcessivel = buscarPedidoAcessivel;
exports.aplicarStatus = aplicarStatus;
exports.cancelarComCompensacao = cancelarComCompensacao;
const estoque_1 = require("../../domain/estoque/estoque");
const fidelidade_1 = require("../../domain/fidelidade/fidelidade");
const calculo_pedido_1 = require("../../domain/pedido/calculo-pedido");
const status_pedido_1 = require("../../domain/pedido/status-pedido");
const promocao_1 = require("../../domain/promocao/promocao");
const errors_1 = require("../../domain/shared/errors");
const money_1 = require("../../domain/shared/money");
const env_1 = require("../../config/env");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const contexto_1 = require("../contexto");
const mappers_1 = require("../mappers");
const catalogo_service_1 = require("./catalogo.service");
/** Escopo de leitura: cliente vê os próprios pedidos; funcionário, os da sua unidade; admin, todos. */
function escopo(usuario) {
    if (usuario.perfil === 'CLIENTE')
        return { clienteId: usuario.id };
    if (usuario.perfil === 'ADMIN')
        return {};
    return { unidadeId: usuario.unidadeId ?? -1 };
}
/**
 * Busca o pedido respeitando o escopo do usuário. Pedido de outro cliente/unidade
 * responde 404 (não revela a existência de pedidos de terceiros).
 */
async function buscarPedidoAcessivel(id, usuario, db = prisma_1.prisma) {
    const pedido = await db.pedido.findFirst({ where: { id, ...escopo(usuario) }, include: mappers_1.PEDIDO_INCLUDE });
    if (!pedido)
        throw new errors_1.NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.', [{ field: 'id', issue: `Pedido ${id} inexistente.` }]);
    return pedido;
}
/** Troca de status com controle otimista de concorrência (só altera se o status ainda for o lido). */
async function aplicarStatus(tx, pedidoId, de, para, usuarioId, motivo, extra = {}) {
    const r = await tx.pedido.updateMany({ where: { id: pedidoId, status: de }, data: { status: para, ...extra } });
    if (r.count === 0) {
        throw new errors_1.ConflictError('PEDIDO_ALTERADO_CONCORRENTEMENTE', 'O pedido foi alterado por outra operação. Consulte-o e tente novamente.');
    }
    await tx.historicoStatusPedido.create({ data: { pedidoId, statusAnterior: de, statusNovo: para, usuarioId, motivo: motivo ?? null } });
}
exports.pedidoService = {
    /**
     * Caso de uso crítico "Realizar Pedido":
     *  valida canal/unidade/cliente -> valida itens e cardápio -> verifica estoque ->
     *  calcula subtotal, promoção e resgate de pontos -> em UMA transação: baixa o
     *  estoque (reserva), grava pedido/itens/histórico, debita pontos e audita.
     */
    async criar(input, ctx, idempotencyKey) {
        const ator = ctx.usuario;
        // Idempotência: repetir a mesma requisição (ex.: timeout no totem) não duplica o pedido.
        if (idempotencyKey) {
            const existente = await prisma_1.prisma.pedido.findUnique({ where: { idempotencyKey }, include: mappers_1.PEDIDO_INCLUDE });
            if (existente) {
                if (existente.criadoPorId !== ator.id) {
                    throw new errors_1.ConflictError('IDEMPOTENCY_KEY_EM_USO', 'Esta Idempotency-Key já foi usada em outra requisição.');
                }
                if (!mesmaRequisicao(existente, input, ator.perfil === 'CLIENTE' ? ator.id : (input.clienteId ?? null))) {
                    throw new errors_1.ValidationError('A Idempotency-Key já foi usada com um pedido diferente.', [{ field: 'idempotency-key', issue: `Chave associada ao pedido ${existente.id}. Gere uma nova chave para um novo pedido.` }], 'IDEMPOTENCY_KEY_CONFLITANTE');
                }
                return { pedido: (0, mappers_1.pedidoDto)(existente), replay: true };
            }
        }
        // --- quem é o cliente e por qual canal/unidade o pedido entra
        let clienteId = input.clienteId ?? null;
        if (ator.perfil === 'CLIENTE') {
            if (clienteId !== null && clienteId !== ator.id)
                throw new errors_1.ForbiddenError('Cliente só pode criar pedidos para si mesmo.');
            if (input.canalPedido === 'BALCAO') {
                throw new errors_1.ForbiddenError('Pedidos do canal BALCAO são registrados apenas por atendentes.', 'CANAL_NAO_PERMITIDO');
            }
            clienteId = ator.id;
        }
        else {
            (0, contexto_1.garantirAcessoUnidade)(ator, input.unidadeId);
        }
        const unidade = await (0, catalogo_service_1.buscarUnidade)(input.unidadeId, true);
        const cliente = clienteId !== null ? await prisma_1.prisma.usuario.findUnique({ where: { id: clienteId } }) : null;
        if (clienteId !== null && (!cliente || !cliente.ativo || cliente.perfil !== 'CLIENTE')) {
            throw new errors_1.NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.', [{ field: 'clienteId', issue: `Cliente ${clienteId} inexistente ou inativo.` }]);
        }
        // --- itens: existência, cardápio da unidade e estoque
        const itensSolicitados = (0, calculo_pedido_1.consolidarItens)(input.itens);
        const estoques = await prisma_1.prisma.estoque.findMany({
            where: { unidadeId: unidade.id, produtoId: { in: itensSolicitados.map((i) => i.produtoId) } },
            include: { produto: true },
        });
        const naoEncontrados = [];
        const semEstoque = [];
        const itensCalculados = itensSolicitados.map((item, idx) => {
            const est = estoques.find((e) => e.produtoId === item.produtoId);
            if (!est || !est.produto.ativo || !est.noCardapio) {
                naoEncontrados.push({ field: `itens[${idx}].produtoId`, issue: `Produto ${item.produtoId} não existe no cardápio da unidade ${unidade.id}.` });
                return null;
            }
            if (est.quantidade < item.quantidade)
                semEstoque.push({ field: `itens[${idx}].quantidade`, issue: `Disponível: ${est.quantidade}` });
            return (0, calculo_pedido_1.calcularItem)(item.produtoId, item.quantidade, (0, money_1.toCents)(est.produto.preco));
        });
        if (naoEncontrados.length)
            throw new errors_1.NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Um ou mais produtos não foram encontrados nesta unidade.', naoEncontrados);
        if (semEstoque.length)
            throw new errors_1.ConflictError('ESTOQUE_INSUFICIENTE', 'Não há quantidade suficiente para um ou mais itens.', semEstoque);
        const itens = itensCalculados.filter((i) => i !== null);
        // --- valores: subtotal, promoção e resgate de pontos
        const subtotalCents = (0, calculo_pedido_1.somarSubtotal)(itens);
        let descontoPromocaoCents = 0;
        let promocaoId = null;
        if (input.codigoPromocao) {
            const promo = await prisma_1.prisma.promocao.findUnique({ where: { codigo: input.codigoPromocao.toUpperCase() } });
            if (!promo) {
                throw new errors_1.ValidationError('Promoção não aplicável a este pedido.', [{ field: 'codigoPromocao', issue: 'Código inexistente.' }], 'PROMOCAO_INVALIDA');
            }
            descontoPromocaoCents = (0, promocao_1.calcularDescontoPromocao)({
                codigo: promo.codigo,
                tipoDesconto: promo.tipoDesconto,
                valor: Number(promo.valor),
                valorMinimoPedidoCents: (0, money_1.toCents)(promo.valorMinimoPedido),
                unidadeId: promo.unidadeId,
                canalPedido: promo.canalPedido,
                inicio: promo.inicio,
                fim: promo.fim,
                ativa: promo.ativa,
            }, { unidadeId: unidade.id, canalPedido: input.canalPedido, subtotalCents, agora: new Date() });
            promocaoId = promo.id;
        }
        const pontos = input.pontosResgatar ?? 0;
        if (pontos > 0 && ator.perfil !== 'CLIENTE') {
            // Resgate exige ação do próprio titular (App/Web/Totem logado): funcionário não gasta pontos de terceiros.
            throw new errors_1.ForbiddenError('O resgate de pontos só pode ser feito pelo próprio cliente.');
        }
        if (pontos > 0 && !cliente) {
            throw new errors_1.ValidationError('Resgate de pontos exige cliente identificado.', [{ field: 'clienteId', issue: 'Informe o cliente para resgatar pontos.' }]);
        }
        const descontoPontosCents = (0, fidelidade_1.calcularDescontoResgate)({
            pontos,
            saldo: cliente?.saldoPontos ?? 0,
            consentimento: cliente?.consentimentoFidelidade ?? false,
            valorBaseCents: subtotalCents - descontoPromocaoCents,
        });
        const totalCents = (0, calculo_pedido_1.calcularTotal)(subtotalCents, descontoPromocaoCents, descontoPontosCents);
        // --- persistência atômica
        const pedidoId = await prisma_1.prisma.$transaction(async (tx) => {
            const pedido = await tx.pedido.create({
                data: {
                    clienteId,
                    unidadeId: unidade.id,
                    criadoPorId: ator.id,
                    canalPedido: input.canalPedido,
                    formaPagamento: input.formaPagamento,
                    subtotal: (0, money_1.toReais)(subtotalCents),
                    desconto: (0, money_1.toReais)(descontoPromocaoCents + descontoPontosCents),
                    total: (0, money_1.toReais)(totalCents),
                    promocaoId,
                    pontosResgatados: pontos,
                    observacao: input.observacao ?? null,
                    idempotencyKey: idempotencyKey ?? null,
                    itens: {
                        create: itens.map((i) => ({
                            produtoId: i.produtoId,
                            quantidade: i.quantidade,
                            precoUnitario: (0, money_1.toReais)(i.precoUnitarioCents),
                            subtotal: (0, money_1.toReais)(i.subtotalCents),
                        })),
                    },
                    historico: { create: { statusAnterior: null, statusNovo: 'AGUARDANDO_PAGAMENTO', usuarioId: ator.id, motivo: `Pedido criado via ${input.canalPedido}` } },
                },
            });
            // Baixa (reserva) de estoque com update condicional: protege contra venda acima do saldo
            // mesmo com pedidos simultâneos na mesma unidade.
            for (const [idx, item] of itens.entries()) {
                const r = await tx.estoque.updateMany({
                    where: { unidadeId: unidade.id, produtoId: item.produtoId, quantidade: { gte: item.quantidade } },
                    data: { quantidade: { decrement: item.quantidade } },
                });
                const atual = await tx.estoque.findUniqueOrThrow({ where: { unidadeId_produtoId: { unidadeId: unidade.id, produtoId: item.produtoId } } });
                if (r.count === 0)
                    (0, estoque_1.garantirDisponibilidade)(atual.quantidade, item.quantidade, `itens[${idx}].quantidade`);
                await tx.movimentacaoEstoque.create({
                    data: {
                        unidadeId: unidade.id,
                        produtoId: item.produtoId,
                        tipo: 'VENDA',
                        quantidade: item.quantidade,
                        saldoApos: atual.quantidade,
                        pedidoId: pedido.id,
                        usuarioId: ator.id,
                        motivo: `Venda - pedido ${pedido.id}`,
                    },
                });
            }
            if (pontos > 0 && cliente) {
                const r = await tx.usuario.updateMany({ where: { id: cliente.id, saldoPontos: { gte: pontos } }, data: { saldoPontos: { decrement: pontos } } });
                if (r.count === 0)
                    throw new errors_1.ConflictError('SALDO_PONTOS_INSUFICIENTE', 'Saldo de pontos insuficiente para o resgate.');
                const { saldoPontos } = await tx.usuario.findUniqueOrThrow({ where: { id: cliente.id } });
                await tx.transacaoFidelidade.create({
                    data: { usuarioId: cliente.id, pedidoId: pedido.id, tipo: 'RESGATE', pontos: -pontos, saldoApos: saldoPontos, descricao: `Resgate no pedido ${pedido.id}` },
                });
            }
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), {
                acao: 'PEDIDO_CRIADO',
                entidade: 'Pedido',
                entidadeId: pedido.id,
                detalhes: { canalPedido: input.canalPedido, unidadeId: unidade.id, total: (0, money_1.toReais)(totalCents), itens: itens.length },
            }, tx);
            return pedido.id;
        });
        const criado = await prisma_1.prisma.pedido.findUniqueOrThrow({ where: { id: pedidoId }, include: mappers_1.PEDIDO_INCLUDE });
        return { pedido: (0, mappers_1.pedidoDto)(criado), replay: false };
    },
    async listar(filtros, ctx) {
        const where = {
            AND: [
                escopo(ctx.usuario),
                {
                    ...(filtros.canalPedido ? { canalPedido: filtros.canalPedido } : {}),
                    ...(filtros.status ? { status: filtros.status } : {}),
                    ...(filtros.unidadeId ? { unidadeId: filtros.unidadeId } : {}),
                    ...(filtros.clienteId ? { clienteId: filtros.clienteId } : {}),
                },
            ],
        };
        const [itens, total] = await Promise.all([
            prisma_1.prisma.pedido.findMany({ where, include: mappers_1.PEDIDO_INCLUDE, orderBy: { id: 'desc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.pedido.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map(mappers_1.pedidoDto), total, filtros);
    },
    async obter(id, ctx) {
        return (0, mappers_1.pedidoDto)(await buscarPedidoAcessivel(id, ctx.usuario));
    },
    async historico(id, ctx) {
        await buscarPedidoAcessivel(id, ctx.usuario);
        const historico = await prisma_1.prisma.historicoStatusPedido.findMany({ where: { pedidoId: id }, orderBy: { id: 'asc' } });
        return historico.map(mappers_1.historicoDto);
    },
    /** Avanço operacional do pedido (cozinha/atendimento). Cancelamento tem fluxo próprio. */
    async atualizarStatus(id, novo, motivo, ctx) {
        if (novo === 'CANCELADO') {
            if (!motivo)
                throw new errors_1.ValidationError('Motivo obrigatório para cancelar.', [{ field: 'motivo', issue: 'Obrigatório quando status = CANCELADO.' }]);
            return this.cancelar(id, motivo, ctx);
        }
        const pedido = await buscarPedidoAcessivel(id, ctx.usuario);
        (0, status_pedido_1.validarTransicao)(pedido.status, novo, ctx.usuario.perfil);
        await prisma_1.prisma.$transaction(async (tx) => {
            await aplicarStatus(tx, id, pedido.status, novo, ctx.usuario.id, motivo);
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'PEDIDO_STATUS_ALTERADO', entidade: 'Pedido', entidadeId: id, detalhes: { de: pedido.status, para: novo, canalPedido: pedido.canalPedido } }, tx);
        });
        return (0, mappers_1.pedidoDto)(await prisma_1.prisma.pedido.findUniqueOrThrow({ where: { id }, include: mappers_1.PEDIDO_INCLUDE }));
    },
    /**
     * Cancelamento com compensações (tudo na mesma transação):
     * devolve estoque, devolve pontos resgatados, retira pontos ganhos e estorna pagamento aprovado.
     */
    async cancelar(id, motivo, ctx) {
        const pedido = await buscarPedidoAcessivel(id, ctx.usuario);
        (0, status_pedido_1.validarTransicao)(pedido.status, 'CANCELADO', ctx.usuario.perfil);
        await cancelarComCompensacao(pedido, motivo, ctx.usuario.id, (0, contexto_1.contextoAuditoria)(ctx));
        return (0, mappers_1.pedidoDto)(await prisma_1.prisma.pedido.findUniqueOrThrow({ where: { id }, include: mappers_1.PEDIDO_INCLUDE }));
    },
    /**
     * Expiração de reservas (executada periodicamente pelo servidor):
     *  1) pagamentos PENDENTE sem confirmação do provedor após o prazo viram ERRO;
     *  2) pedidos não pagos sem atividade após o prazo são cancelados pelo SISTEMA,
     *     devolvendo o estoque reservado e os pontos resgatados.
     */
    async expirarReservas(agora = new Date()) {
        const limitePagamento = new Date(agora.getTime() - env_1.env.PAGAMENTO_PENDENTE_EXPIRACAO_MINUTOS * 60_000);
        const pagamentosExpirados = await prisma_1.prisma.pagamento.updateMany({
            where: { status: 'PENDENTE', updatedAt: { lt: limitePagamento } },
            data: { status: 'ERRO', motivoRecusa: 'Sem confirmação do provedor dentro do prazo.' },
        });
        const limitePedido = new Date(agora.getTime() - env_1.env.PEDIDO_EXPIRACAO_MINUTOS * 60_000);
        const vencidos = await prisma_1.prisma.pedido.findMany({
            where: { status: { in: [...status_pedido_1.STATUS_PAGAVEIS] }, updatedAt: { lt: limitePedido }, pagamentos: { none: { status: 'PENDENTE' } } },
            include: mappers_1.PEDIDO_INCLUDE,
            take: 200,
        });
        let pedidosExpirados = 0;
        for (const pedido of vencidos) {
            try {
                await cancelarComCompensacao(pedido, `Reserva expirada: pedido sem pagamento após ${env_1.env.PEDIDO_EXPIRACAO_MINUTOS} minutos.`, null, { perfil: 'SISTEMA' });
                pedidosExpirados++;
            }
            catch (err) {
                // Pedido alterado em paralelo (ex.: pago agora): ignora e segue para os demais.
                if (!(err instanceof errors_1.ConflictError))
                    throw err;
            }
        }
        return { pagamentosExpirados: pagamentosExpirados.count, pedidosExpirados };
    },
};
/**
 * Cancela o pedido aplicando todas as compensações numa única transação.
 * Usado pelo cancelamento manual, pela expiração de reservas e pela anonimização (SISTEMA, usuarioId nulo).
 */
async function cancelarComCompensacao(pedido, motivo, usuarioId, auditoria) {
    const id = pedido.id;
    await prisma_1.prisma.$transaction(async (tx) => {
        await aplicarStatus(tx, id, pedido.status, 'CANCELADO', usuarioId, motivo);
        for (const item of pedido.itens) {
            const est = await tx.estoque.update({
                where: { unidadeId_produtoId: { unidadeId: pedido.unidadeId, produtoId: item.produtoId } },
                data: { quantidade: { increment: item.quantidade } },
            });
            await tx.movimentacaoEstoque.create({
                data: {
                    unidadeId: pedido.unidadeId,
                    produtoId: item.produtoId,
                    tipo: 'ESTORNO',
                    quantidade: item.quantidade,
                    saldoApos: est.quantidade,
                    pedidoId: id,
                    usuarioId,
                    motivo: `Cancelamento do pedido ${id}`,
                },
            });
        }
        if (pedido.clienteId && (pedido.pontosResgatados > 0 || pedido.pontosGerados > 0)) {
            const cliente = await tx.usuario.findUniqueOrThrow({ where: { id: pedido.clienteId } });
            // Nunca deixa o saldo negativo: retira no máximo o que o cliente tem (após a devolução).
            const retirar = Math.min(cliente.saldoPontos + pedido.pontosResgatados, pedido.pontosGerados);
            const ajuste = pedido.pontosResgatados - retirar;
            const atualizado = await tx.usuario.update({ where: { id: cliente.id }, data: { saldoPontos: { increment: ajuste } } });
            await tx.transacaoFidelidade.create({
                data: {
                    usuarioId: cliente.id,
                    pedidoId: id,
                    tipo: 'ESTORNO',
                    pontos: ajuste,
                    saldoApos: atualizado.saldoPontos,
                    descricao: `Estorno do pedido ${id} cancelado (devolvidos ${pedido.pontosResgatados}, retirados ${retirar})`,
                },
            });
        }
        const estornados = await tx.pagamento.updateMany({ where: { pedidoId: id, status: 'APROVADO' }, data: { status: 'ESTORNADO' } });
        await (0, audit_logger_1.registrarAuditoria)(auditoria, {
            acao: usuarioId === null ? 'PEDIDO_EXPIRADO' : 'PEDIDO_CANCELADO',
            entidade: 'Pedido',
            entidadeId: id,
            detalhes: { statusAnterior: pedido.status, motivo, pagamentosEstornados: estornados.count },
        }, tx);
    });
}
/** A requisição repetida tem o mesmo conteúdo (canal, unidade, cliente e itens) do pedido gravado com a chave? */
function mesmaRequisicao(existente, input, clienteIdEfetivo) {
    if (existente.canalPedido !== input.canalPedido || existente.unidadeId !== input.unidadeId)
        return false;
    if (clienteIdEfetivo !== null && existente.clienteId !== clienteIdEfetivo)
        return false;
    const pedidos = (0, calculo_pedido_1.consolidarItens)(input.itens).sort((a, b) => a.produtoId - b.produtoId);
    const gravados = existente.itens.map((i) => ({ produtoId: i.produtoId, quantidade: i.quantidade })).sort((a, b) => a.produtoId - b.produtoId);
    return JSON.stringify(pedidos) === JSON.stringify(gravados);
}
//# sourceMappingURL=pedido.service.js.map