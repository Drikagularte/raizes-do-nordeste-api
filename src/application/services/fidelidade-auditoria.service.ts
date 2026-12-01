import { FIDELIDADE } from '../../domain/fidelidade/fidelidade';
import { NotFoundError } from '../../domain/shared/errors';
import { prisma } from '../../infrastructure/database/prisma';
import { type Paginacao, paginar, skipTake } from '../contexto';

/** Consulta do programa de fidelidade (saldo, regras e extrato). */
export const fidelidadeService = {
  async saldo(usuarioId: number) {
    const u = await prisma.usuario.findUnique({ where: { id: usuarioId } });
    if (!u || !u.ativo) throw new NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
    return {
      saldoPontos: u.saldoPontos,
      equivalenteEmReais: (u.saldoPontos * FIDELIDADE.CENTAVOS_POR_PONTO) / 100,
      consentimentoFidelidade: u.consentimentoFidelidade,
      regras: {
        pontosPorReal: FIDELIDADE.PONTOS_POR_REAL,
        valorDoPontoEmReais: FIDELIDADE.CENTAVOS_POR_PONTO / 100,
        resgateMinimo: FIDELIDADE.RESGATE_MINIMO,
        percentualMaximoDoPedido: FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE,
        versaoTermo: FIDELIDADE.VERSAO_TERMO,
      },
    };
  },

  async extrato(usuarioId: number, filtros: Paginacao) {
    const where = { usuarioId };
    const [itens, total] = await Promise.all([
      prisma.transacaoFidelidade.findMany({ where, orderBy: { id: 'desc' }, ...skipTake(filtros) }),
      prisma.transacaoFidelidade.count({ where }),
    ]);
    return paginar(
      itens.map((t) => ({ id: t.id, tipo: t.tipo, pontos: t.pontos, saldoApos: t.saldoApos, pedidoId: t.pedidoId, descricao: t.descricao, createdAt: t.createdAt })),
      total,
      filtros,
    );
  },
};

/** Consulta da trilha de auditoria (somente ADMIN). */
export const auditoriaService = {
  async listar(filtros: Paginacao & { acao?: string; entidade?: string; entidadeId?: string; usuarioId?: number }) {
    const where = {
      ...(filtros.acao ? { acao: filtros.acao } : {}),
      ...(filtros.entidade ? { entidade: filtros.entidade } : {}),
      ...(filtros.entidadeId ? { entidadeId: filtros.entidadeId } : {}),
      ...(filtros.usuarioId ? { usuarioId: filtros.usuarioId } : {}),
    };
    const [itens, total] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, ...skipTake(filtros) }),
      prisma.auditLog.count({ where }),
    ]);
    return paginar(
      itens.map((a) => ({
        id: a.id,
        acao: a.acao,
        entidade: a.entidade,
        entidadeId: a.entidadeId,
        usuarioId: a.usuarioId,
        perfil: a.perfil,
        detalhes: a.detalhes ? (JSON.parse(a.detalhes) as Record<string, unknown>) : null,
        ip: a.ip,
        requestId: a.requestId,
        createdAt: a.createdAt,
      })),
      total,
      filtros,
    );
  },
};
