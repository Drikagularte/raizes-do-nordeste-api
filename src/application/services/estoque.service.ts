import { garantirDisponibilidade } from '../../domain/estoque/estoque';
import type { TipoMovimentacaoManual } from '../../domain/shared/enums';
import { NotFoundError } from '../../domain/shared/errors';
import { registrarAuditoria } from '../../infrastructure/audit/audit-logger';
import { prisma } from '../../infrastructure/database/prisma';
import { type Contexto, contextoAuditoria, garantirAcessoUnidade, type Paginacao, paginar, skipTake } from '../contexto';
import { buscarUnidade } from './catalogo.service';

export interface MovimentacaoInput {
  unidadeId: number;
  produtoId: number;
  tipo: TipoMovimentacaoManual;
  quantidade: number;
  motivo?: string;
}

/** Caso de uso: controle de estoque por unidade (consulta de saldo, entrada e saída). */
export const estoqueService = {
  async saldo(unidadeId: number, ctx: Contexto, filtros: Paginacao & { apenasIndisponiveis?: boolean }) {
    garantirAcessoUnidade(ctx.usuario, unidadeId);
    const unidade = await buscarUnidade(unidadeId);
    // Indisponível = sem saldo OU produto inativo (mesma regra do campo `disponivel`).
    const where = { unidadeId, ...(filtros.apenasIndisponiveis ? { OR: [{ quantidade: { lte: 0 } }, { produto: { ativo: false } }] } : {}) };
    const [itens, total] = await Promise.all([
      prisma.estoque.findMany({ where, include: { produto: true }, orderBy: { produtoId: 'asc' }, ...skipTake(filtros) }),
      prisma.estoque.count({ where }),
    ]);
    const pagina = paginar(
      itens.map((e) => ({
        produtoId: e.produtoId,
        produto: e.produto.nome,
        categoria: e.produto.categoria,
        quantidade: e.quantidade,
        disponivel: e.quantidade > 0 && e.produto.ativo,
        noCardapio: e.noCardapio,
        atualizadoEm: e.updatedAt,
      })),
      total,
      filtros,
    );
    return { unidade: { id: unidade.id, nome: unidade.nome }, ...pagina };
  },

  /**
   * Registra ENTRADA (reposição) ou SAIDA (perda/avaria/consumo interno).
   * A saída usa update condicional (quantidade >= solicitada) dentro da transação,
   * garantindo que duas operações simultâneas não deixem o saldo negativo.
   */
  async movimentar(input: MovimentacaoInput, ctx: Contexto) {
    garantirAcessoUnidade(ctx.usuario, input.unidadeId);
    await buscarUnidade(input.unidadeId);
    const produto = await prisma.produto.findUnique({ where: { id: input.produtoId } });
    if (!produto) throw new NotFoundError('PRODUTO_NAO_ENCONTRADO', 'Produto não encontrado.', [{ field: 'produtoId', issue: `Produto ${input.produtoId} inexistente.` }]);

    return prisma.$transaction(async (tx) => {
      const chave = { unidadeId_produtoId: { unidadeId: input.unidadeId, produtoId: input.produtoId } };
      let saldoApos: number;
      if (input.tipo === 'ENTRADA') {
        const estoque = await tx.estoque.upsert({
          where: chave,
          create: { unidadeId: input.unidadeId, produtoId: input.produtoId, quantidade: input.quantidade },
          update: { quantidade: { increment: input.quantidade } },
        });
        saldoApos = estoque.quantidade;
      } else {
        const r = await tx.estoque.updateMany({
          where: { unidadeId: input.unidadeId, produtoId: input.produtoId, quantidade: { gte: input.quantidade } },
          data: { quantidade: { decrement: input.quantidade } },
        });
        if (r.count === 0) {
          const atual = await tx.estoque.findUnique({ where: chave });
          garantirDisponibilidade(atual?.quantidade ?? 0, input.quantidade, 'quantidade');
        }
        saldoApos = (await tx.estoque.findUniqueOrThrow({ where: chave })).quantidade;
      }
      const mov = await tx.movimentacaoEstoque.create({
        data: { ...input, saldoApos, usuarioId: ctx.usuario.id },
      });
      await registrarAuditoria(
        contextoAuditoria(ctx),
        { acao: 'ESTOQUE_MOVIMENTADO', entidade: 'Estoque', entidadeId: `${input.unidadeId}:${input.produtoId}`, detalhes: { tipo: input.tipo, quantidade: input.quantidade, saldoApos } },
        tx,
      );
      return {
        id: mov.id,
        unidadeId: mov.unidadeId,
        produtoId: mov.produtoId,
        tipo: mov.tipo,
        quantidade: mov.quantidade,
        saldoApos: mov.saldoApos,
        motivo: mov.motivo,
        createdAt: mov.createdAt,
      };
    });
  },

  async movimentacoes(filtros: Paginacao & { unidadeId: number; produtoId?: number }, ctx: Contexto) {
    garantirAcessoUnidade(ctx.usuario, filtros.unidadeId);
    const where = { unidadeId: filtros.unidadeId, ...(filtros.produtoId ? { produtoId: filtros.produtoId } : {}) };
    const [itens, total] = await Promise.all([
      prisma.movimentacaoEstoque.findMany({ where, orderBy: { id: 'desc' }, ...skipTake(filtros) }),
      prisma.movimentacaoEstoque.count({ where }),
    ]);
    return paginar(
      itens.map((m) => ({
        id: m.id,
        produtoId: m.produtoId,
        tipo: m.tipo,
        quantidade: m.quantidade,
        saldoApos: m.saldoApos,
        motivo: m.motivo,
        pedidoId: m.pedidoId,
        usuarioId: m.usuarioId,
        createdAt: m.createdAt,
      })),
      total,
      filtros,
    );
  },
};
