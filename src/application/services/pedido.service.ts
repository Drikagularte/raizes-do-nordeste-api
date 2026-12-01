import type { Prisma } from '@prisma/client';
import { garantirDisponibilidade } from '../../domain/estoque/estoque';
import { calcularDescontoResgate } from '../../domain/fidelidade/fidelidade';
import { calcularItem, calcularTotal, consolidarItens, somarSubtotal } from '../../domain/pedido/calculo-pedido';
import { STATUS_PAGAVEIS, validarTransicao } from '../../domain/pedido/status-pedido';
import { calcularDescontoPromocao } from '../../domain/promocao/promocao';
import type { CanalPedido, FormaPagamento, StatusPedido } from '../../domain/shared/enums';
import { ConflictError, type ErrorDetail, ForbiddenError, NotFoundError, ValidationError } from '../../domain/shared/errors';
import { toCents, toReais } from '../../domain/shared/money';
import { env } from '../../config/env';
import { type ContextoRequisicao, registrarAuditoria } from '../../infrastructure/audit/audit-logger';
import { type Db, prisma } from '../../infrastructure/database/prisma';
import { type Contexto, contextoAuditoria, garantirAcessoUnidade, type Paginacao, paginar, skipTake, type UsuarioAutenticado } from '../contexto';
import { historicoDto, PEDIDO_INCLUDE, pedidoDto } from '../mappers';
import { buscarUnidade } from './catalogo.service';

export interface CriarPedidoInput {
  canalPedido: CanalPedido;
  unidadeId: number;
  clienteId?: number | null;
  itens: { produtoId: number; quantidade: number }[];
  formaPagamento: FormaPagamento;
  codigoPromocao?: string;
  pontosResgatar?: number;
  observacao?: string;
}

export interface FiltrosPedido extends Paginacao {
  canalPedido?: CanalPedido;
  status?: StatusPedido;
  unidadeId?: number;
  clienteId?: number;
}

/** Escopo de leitura: cliente vê os próprios pedidos; funcionário, os da sua unidade; admin, todos. */
function escopo(usuario: UsuarioAutenticado): Prisma.PedidoWhereInput {
  if (usuario.perfil === 'CLIENTE') return { clienteId: usuario.id };
  if (usuario.perfil === 'ADMIN') return {};
  return { unidadeId: usuario.unidadeId ?? -1 };
}

/**
 * Busca o pedido respeitando o escopo do usuário. Pedido de outro cliente/unidade
 * responde 404 (não revela a existência de pedidos de terceiros).
 */
export async function buscarPedidoAcessivel(id: number, usuario: UsuarioAutenticado, db: Db = prisma) {
  const pedido = await db.pedido.findFirst({ where: { id, ...escopo(usuario) }, include: PEDIDO_INCLUDE });
  if (!pedido) throw new NotFoundError('PEDIDO_NAO_ENCONTRADO', 'Pedido não encontrado.', [{ field: 'id', issue: `Pedido ${id} inexistente.` }]);
  return pedido;
}

/** Troca de status com controle otimista de concorrência (só altera se o status ainda for o lido). */
export async function aplicarStatus(
  tx: Prisma.TransactionClient,
  pedidoId: number,
  de: StatusPedido,
  para: StatusPedido,
  usuarioId: number | null,
  motivo?: string | null,
  extra: Prisma.PedidoUpdateManyMutationInput = {},
) {
  const r = await tx.pedido.updateMany({ where: { id: pedidoId, status: de }, data: { status: para, ...extra } });
  if (r.count === 0) {
    throw new ConflictError('PEDIDO_ALTERADO_CONCORRENTEMENTE', 'O pedido foi alterado por outra operação. Consulte-o e tente novamente.');
  }
  await tx.historicoStatusPedido.create({ data: { pedidoId, statusAnterior: de, statusNovo: para, usuarioId, motivo: motivo ?? null } });
}

export const pedidoService = {
  /**
   * Caso de uso crítico "Realizar Pedido":
   *  valida canal/unidade/cliente -> valida itens e cardápio -> verifica estoque ->
   *  calcula subtotal, promoção e resgate de pontos -> em UMA transação: baixa o
   *  estoque (reserva), grava pedido/itens/histórico, debita pontos e audita.
   */
  async criar(input: CriarPedidoInput, ctx: Contexto, idempotencyKey?: string) {
    const ator = ctx.usuario;

    // Idempotência: repetir a mesma requisição (ex.: timeout no totem) não duplica o pedido.
    if (idempotencyKey) {
      const existente = await prisma.pedido.findUnique({ where: { idempotencyKey }, include: PEDIDO_INCLUDE });
      if (existente) {
        if (existente.criadoPorId !== ator.id) {
          throw new ConflictError('IDEMPOTENCY_KEY_EM_USO', 'Esta Idempotency-Key já foi usada em outra requisição.');
        }
        if (!mesmaRequisicao(existente, input, ator.perfil === 'CLIENTE' ? ator.id : (input.clienteId ?? null))) {
          throw new ValidationError(
            'A Idempotency-Key já foi usada com um pedido diferente.',
            [{ field: 'idempotency-key', issue: `Chave associada ao pedido ${existente.id}. Gere uma nova chave para um novo pedido.` }],
            'IDEMPOTENCY_KEY_CONFLITANTE',
          );
        }
        return { pedido: pedidoDto(existente), replay: true };
      }
    }

    // --- quem é o cliente e por qual canal/unidade o pedido entra
    let clienteId: number | null = input.clienteId ?? null;
    if (ator.perfil === 'CLIENTE') {
      if (clienteId !== null && clienteId !== ator.id) throw new ForbiddenError('Cliente só pode criar pedidos para si mesmo.');
      if (input.canalPedido === 'BALCAO') {
        throw new ForbiddenError('Pedidos do canal BALCAO são registrados apenas por atendentes.', 'CANAL_NAO_PERMITIDO');
      }
      clienteId = ator.id;
    } else {
      garantirAcessoUnidade(ator, input.unidadeId);
    }
    const unidade = await buscarUnidade(input.unidadeId, true);
    const cliente = clienteId !== null ? await prisma.usuario.findUnique({ where: { id: clienteId } }) : null;
    if (clienteId !== null && (!cliente || !cliente.ativo || cliente.perfil !== 'CLIENTE')) {
      throw new NotFoundError('CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.', [{ field: 'clienteId', issue: `Cliente ${clienteId} inexistente ou inativo.` }]);
    }

    // --- itens: existência, cardápio da unidade e estoque
    const itensSolicitados = consolidarItens(input.itens);
    const estoques = await prisma.estoque.findMany({
      where: { unidadeId: unidade.id, produtoId: { in: itensSolicitados.map((i) => i.produtoId) } },
      include: { produto: true },
    });
    const naoEncontrados: ErrorDetail[] = [];
    const semEstoque: ErrorDetail[] = [];
    const itensCalculados = itensSolicitados.map((item, idx) => {
      const est = estoques.find((e) => e.produtoId === item.produtoId);
      if (!est || !est.produto.ativo || !est.noCardapio) {
        naoEncontrados.push({ field: `itens[${idx}].produtoId`, issue: `Produto ${item.produtoId} não existe no cardápio da unidade ${unidade.id}.` });
        return null;
      }
      if (est.quantidade < item.quantidade) semEstoque.push({ field: `itens[${idx}].quantidade`, issue: `Disponível: ${est.quantidade}` });
      return calcularItem(item.produtoId, item.quantidade, toCents(est.produto.preco));
    });
    if (naoEncontrados.length) throw new NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Um ou mais produtos não foram encontrados nesta unidade.', naoEncontrados);
    if (semEstoque.length) throw new ConflictError('ESTOQUE_INSUFICIENTE', 'Não há quantidade suficiente para um ou mais itens.', semEstoque);
    const itens = itensCalculados.filter((i): i is NonNullable<typeof i> => i !== null);

    // --- valores: subtotal, promoção e resgate de pontos
    const subtotalCents = somarSubtotal(itens);
    let descontoPromocaoCents = 0;
    let promocaoId: number | null = null;
    if (input.codigoPromocao) {
      const promo = await prisma.promocao.findUnique({ where: { codigo: input.codigoPromocao.toUpperCase() } });
      if (!promo) {
        throw new ValidationError('Promoção não aplicável a este pedido.', [{ field: 'codigoPromocao', issue: 'Código inexistente.' }], 'PROMOCAO_INVALIDA');
      }
      descontoPromocaoCents = calcularDescontoPromocao(
        {
          codigo: promo.codigo,
          tipoDesconto: promo.tipoDesconto,
          valor: Number(promo.valor),
          valorMinimoPedidoCents: toCents(promo.valorMinimoPedido),
          unidadeId: promo.unidadeId,
          canalPedido: promo.canalPedido,
          inicio: promo.inicio,
          fim: promo.fim,
          ativa: promo.ativa,
        },
        { unidadeId: unidade.id, canalPedido: input.canalPedido, subtotalCents, agora: new Date() },
      );
      promocaoId = promo.id;
    }
    const pontos = input.pontosResgatar ?? 0;
    if (pontos > 0 && ator.perfil !== 'CLIENTE') {
      // Resgate exige ação do próprio titular (App/Web/Totem logado): funcionário não gasta pontos de terceiros.
      throw new ForbiddenError('O resgate de pontos só pode ser feito pelo próprio cliente.');
    }
    if (pontos > 0 && !cliente) {
      throw new ValidationError('Resgate de pontos exige cliente identificado.', [{ field: 'clienteId', issue: 'Informe o cliente para resgatar pontos.' }]);
    }
    const descontoPontosCents = calcularDescontoResgate({
      pontos,
      saldo: cliente?.saldoPontos ?? 0,
      consentimento: cliente?.consentimentoFidelidade ?? false,
      valorBaseCents: subtotalCents - descontoPromocaoCents,
    });
    const totalCents = calcularTotal(subtotalCents, descontoPromocaoCents, descontoPontosCents);

    // --- persistência atômica
    const pedidoId = await prisma.$transaction(async (tx) => {
      const pedido = await tx.pedido.create({
        data: {
          clienteId,
          unidadeId: unidade.id,
          criadoPorId: ator.id,
          canalPedido: input.canalPedido,
          formaPagamento: input.formaPagamento,
          subtotal: toReais(subtotalCents),
          desconto: toReais(descontoPromocaoCents + descontoPontosCents),
          total: toReais(totalCents),
          promocaoId,
          pontosResgatados: pontos,
          observacao: input.observacao ?? null,
          idempotencyKey: idempotencyKey ?? null,
          itens: {
            create: itens.map((i) => ({
              produtoId: i.produtoId,
              quantidade: i.quantidade,
              precoUnitario: toReais(i.precoUnitarioCents),
              subtotal: toReais(i.subtotalCents),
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
        if (r.count === 0) garantirDisponibilidade(atual.quantidade, item.quantidade, `itens[${idx}].quantidade`);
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
        if (r.count === 0) throw new ConflictError('SALDO_PONTOS_INSUFICIENTE', 'Saldo de pontos insuficiente para o resgate.');
        const { saldoPontos } = await tx.usuario.findUniqueOrThrow({ where: { id: cliente.id } });
        await tx.transacaoFidelidade.create({
          data: { usuarioId: cliente.id, pedidoId: pedido.id, tipo: 'RESGATE', pontos: -pontos, saldoApos: saldoPontos, descricao: `Resgate no pedido ${pedido.id}` },
        });
      }

      await registrarAuditoria(
        contextoAuditoria(ctx),
        {
          acao: 'PEDIDO_CRIADO',
          entidade: 'Pedido',
          entidadeId: pedido.id,
          detalhes: { canalPedido: input.canalPedido, unidadeId: unidade.id, total: toReais(totalCents), itens: itens.length },
        },
        tx,
      );
      return pedido.id;
    });

    const criado = await prisma.pedido.findUniqueOrThrow({ where: { id: pedidoId }, include: PEDIDO_INCLUDE });
    return { pedido: pedidoDto(criado), replay: false };
  },

  async listar(filtros: FiltrosPedido, ctx: Contexto) {
    const where: Prisma.PedidoWhereInput = {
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
      prisma.pedido.findMany({ where, include: PEDIDO_INCLUDE, orderBy: { id: 'desc' }, ...skipTake(filtros) }),
      prisma.pedido.count({ where }),
    ]);
    return paginar(itens.map(pedidoDto), total, filtros);
  },

  async obter(id: number, ctx: Contexto) {
    return pedidoDto(await buscarPedidoAcessivel(id, ctx.usuario));
  },

  async historico(id: number, ctx: Contexto) {
    await buscarPedidoAcessivel(id, ctx.usuario);
    const historico = await prisma.historicoStatusPedido.findMany({ where: { pedidoId: id }, orderBy: { id: 'asc' } });
    return historico.map(historicoDto);
  },

  /** Avanço operacional do pedido (cozinha/atendimento). Cancelamento tem fluxo próprio. */
  async atualizarStatus(id: number, novo: StatusPedido, motivo: string | undefined, ctx: Contexto) {
    if (novo === 'CANCELADO') {
      if (!motivo) throw new ValidationError('Motivo obrigatório para cancelar.', [{ field: 'motivo', issue: 'Obrigatório quando status = CANCELADO.' }]);
      return this.cancelar(id, motivo, ctx);
    }
    const pedido = await buscarPedidoAcessivel(id, ctx.usuario);
    validarTransicao(pedido.status, novo, ctx.usuario.perfil);
    await prisma.$transaction(async (tx) => {
      await aplicarStatus(tx, id, pedido.status, novo, ctx.usuario.id, motivo);
      await registrarAuditoria(contextoAuditoria(ctx), { acao: 'PEDIDO_STATUS_ALTERADO', entidade: 'Pedido', entidadeId: id, detalhes: { de: pedido.status, para: novo, canalPedido: pedido.canalPedido } }, tx);
    });
    return pedidoDto(await prisma.pedido.findUniqueOrThrow({ where: { id }, include: PEDIDO_INCLUDE }));
  },

  /**
   * Cancelamento com compensações (tudo na mesma transação):
   * devolve estoque, devolve pontos resgatados, retira pontos ganhos e estorna pagamento aprovado.
   */
  async cancelar(id: number, motivo: string, ctx: Contexto) {
    const pedido = await buscarPedidoAcessivel(id, ctx.usuario);
    validarTransicao(pedido.status, 'CANCELADO', ctx.usuario.perfil);
    await cancelarComCompensacao(pedido, motivo, ctx.usuario.id, contextoAuditoria(ctx));
    return pedidoDto(await prisma.pedido.findUniqueOrThrow({ where: { id }, include: PEDIDO_INCLUDE }));
  },

  /**
   * Expiração de reservas (executada periodicamente pelo servidor):
   *  1) pagamentos PENDENTE sem confirmação do provedor após o prazo viram ERRO;
   *  2) pedidos não pagos sem atividade após o prazo são cancelados pelo SISTEMA,
   *     devolvendo o estoque reservado e os pontos resgatados.
   */
  async expirarReservas(agora = new Date()) {
    const limitePagamento = new Date(agora.getTime() - env.PAGAMENTO_PENDENTE_EXPIRACAO_MINUTOS * 60_000);
    const pagamentosExpirados = await prisma.pagamento.updateMany({
      where: { status: 'PENDENTE', updatedAt: { lt: limitePagamento } },
      data: { status: 'ERRO', motivoRecusa: 'Sem confirmação do provedor dentro do prazo.' },
    });

    const limitePedido = new Date(agora.getTime() - env.PEDIDO_EXPIRACAO_MINUTOS * 60_000);
    const vencidos = await prisma.pedido.findMany({
      where: { status: { in: [...STATUS_PAGAVEIS] }, updatedAt: { lt: limitePedido }, pagamentos: { none: { status: 'PENDENTE' } } },
      include: PEDIDO_INCLUDE,
      take: 200,
    });
    let pedidosExpirados = 0;
    for (const pedido of vencidos) {
      try {
        await cancelarComCompensacao(pedido, `Reserva expirada: pedido sem pagamento após ${env.PEDIDO_EXPIRACAO_MINUTOS} minutos.`, null, { perfil: 'SISTEMA' });
        pedidosExpirados++;
      } catch (err) {
        // Pedido alterado em paralelo (ex.: pago agora): ignora e segue para os demais.
        if (!(err instanceof ConflictError)) throw err;
      }
    }
    return { pagamentosExpirados: pagamentosExpirados.count, pedidosExpirados };
  },
};

type PedidoCompleto = Awaited<ReturnType<typeof buscarPedidoAcessivel>>;

/**
 * Cancela o pedido aplicando todas as compensações numa única transação.
 * Usado pelo cancelamento manual, pela expiração de reservas e pela anonimização (SISTEMA, usuarioId nulo).
 */
export async function cancelarComCompensacao(pedido: PedidoCompleto, motivo: string, usuarioId: number | null, auditoria: ContextoRequisicao) {
  const id = pedido.id;
  await prisma.$transaction(async (tx) => {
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
    await registrarAuditoria(
      auditoria,
      {
        acao: usuarioId === null ? 'PEDIDO_EXPIRADO' : 'PEDIDO_CANCELADO',
        entidade: 'Pedido',
        entidadeId: id,
        detalhes: { statusAnterior: pedido.status, motivo, pagamentosEstornados: estornados.count },
      },
      tx,
    );
  });
}

/** A requisição repetida tem o mesmo conteúdo (canal, unidade, cliente e itens) do pedido gravado com a chave? */
function mesmaRequisicao(existente: PedidoCompleto, input: CriarPedidoInput, clienteIdEfetivo: number | null): boolean {
  if (existente.canalPedido !== input.canalPedido || existente.unidadeId !== input.unidadeId) return false;
  if (clienteIdEfetivo !== null && existente.clienteId !== clienteIdEfetivo) return false;
  const pedidos = consolidarItens(input.itens).sort((a, b) => a.produtoId - b.produtoId);
  const gravados = existente.itens.map((i) => ({ produtoId: i.produtoId, quantidade: i.quantidade })).sort((a, b) => a.produtoId - b.produtoId);
  return JSON.stringify(pedidos) === JSON.stringify(gravados);
}
