import type { Db } from '../database/prisma';
import { prisma } from '../database/prisma';
import { logger } from '../logging/logger';

/**
 * Trilha de auditoria persistida (tabela audit_logs). Registra QUEM fez O QUÊ,
 * em QUAL recurso, QUANDO, de onde (IP) e em qual requisição (requestId).
 * Nunca grava senha, token ou dado de pagamento nos detalhes.
 */
export interface ContextoRequisicao {
  usuarioId?: number | null;
  perfil?: string | null;
  ip?: string | null;
  requestId?: string | null;
}

export interface EventoAuditoria {
  acao: string;
  entidade: string;
  entidadeId?: string | number | null;
  detalhes?: Record<string, unknown>;
}

export async function registrarAuditoria(ctx: ContextoRequisicao, evento: EventoAuditoria, db: Db = prisma): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        usuarioId: ctx.usuarioId ?? null,
        perfil: ctx.perfil ?? null,
        acao: evento.acao,
        entidade: evento.entidade,
        entidadeId: evento.entidadeId != null ? String(evento.entidadeId) : null,
        detalhes: evento.detalhes ? JSON.stringify(evento.detalhes) : null,
        ip: ctx.ip ?? null,
        requestId: ctx.requestId ?? null,
      },
    });
  } catch (err) {
    // Dentro de transação o erro deve propagar (rollback); fora dela não derruba a requisição.
    if (db !== prisma) throw err;
    logger.error({ err, evento }, 'Falha ao gravar auditoria');
  }
}
