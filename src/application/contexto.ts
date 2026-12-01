import type { Perfil } from '../domain/shared/enums';
import { ForbiddenError } from '../domain/shared/errors';
import type { ContextoRequisicao } from '../infrastructure/audit/audit-logger';

/** Usuário autenticado extraído do JWT. */
export interface UsuarioAutenticado {
  id: number;
  perfil: Perfil;
  unidadeId: number | null;
}

/** Contexto de execução de um caso de uso (quem chamou e de onde). */
export interface Contexto {
  usuario: UsuarioAutenticado;
  ip?: string;
  requestId?: string;
}

export interface ContextoAnonimo {
  usuario?: UsuarioAutenticado;
  ip?: string;
  requestId?: string;
}

export function contextoAuditoria(ctx: ContextoAnonimo): ContextoRequisicao {
  return { usuarioId: ctx.usuario?.id ?? null, perfil: ctx.usuario?.perfil ?? null, ip: ctx.ip ?? null, requestId: ctx.requestId ?? null };
}

export const isFuncionarioDeUnidade = (u: UsuarioAutenticado) => u.perfil === 'GERENTE' || u.perfil === 'ATENDENTE' || u.perfil === 'COZINHA';

/**
 * Escopo por unidade: ADMIN atua na rede inteira; gerente/atendente/cozinha
 * apenas na unidade em que estão lotados.
 */
export function garantirAcessoUnidade(u: UsuarioAutenticado, unidadeId: number): void {
  if (u.perfil === 'ADMIN') return;
  if (isFuncionarioDeUnidade(u) && u.unidadeId === unidadeId) return;
  throw new ForbiddenError('Você só pode operar na unidade em que está lotado.');
}

// ---------------------------------------------------------------- paginação

export interface Paginacao {
  page: number;
  limit: number;
}

export interface Pagina<T> {
  data: T[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export function paginar<T>(data: T[], total: number, { page, limit }: Paginacao): Pagina<T> {
  return { data, meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
}

export const skipTake = ({ page, limit }: Paginacao) => ({ skip: (page - 1) * limit, take: limit });
