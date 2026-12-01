import type { Request } from 'express';
import type { Contexto, ContextoAnonimo } from '../../application/contexto';
import { UnauthorizedError } from '../../domain/shared/errors';

/** Monta o contexto do caso de uso a partir da requisição HTTP autenticada. */
export function ctx(req: Request): Contexto {
  if (!req.usuario) throw new UnauthorizedError();
  return { usuario: req.usuario, ip: req.ip, requestId: req.requestId };
}

export function ctxAnonimo(req: Request): ContextoAnonimo {
  return { usuario: req.usuario, ip: req.ip, requestId: req.requestId };
}
