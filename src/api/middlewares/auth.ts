import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UsuarioAutenticado } from '../../application/contexto';
import type { Perfil } from '../../domain/shared/enums';
import { ForbiddenError, UnauthorizedError } from '../../domain/shared/errors';
import { prisma } from '../../infrastructure/database/prisma';
import { verificarAccessToken } from '../../infrastructure/security/tokens';

declare module 'express-serve-static-core' {
  interface Request {
    usuario?: UsuarioAutenticado;
    requestId?: string;
    rawBody?: Buffer;
  }
}

/**
 * Autenticação: exige "Authorization: Bearer <JWT>" válido e usuário ainda ativo
 * (um usuário anonimizado/desativado perde o acesso imediatamente).
 */
export async function autenticar(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedError('Token de acesso ausente. Envie o header Authorization: Bearer <token>.');
    }
    let payload;
    try {
      payload = verificarAccessToken(header.slice(7).trim());
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) throw new UnauthorizedError('Token de acesso expirado. Use POST /auth/refresh.', 'TOKEN_EXPIRADO');
      throw new UnauthorizedError('Token de acesso inválido.', 'TOKEN_INVALIDO');
    }
    const usuario = await prisma.usuario.findUnique({ where: { id: payload.sub }, select: { id: true, ativo: true, perfil: true, unidadeId: true } });
    if (!usuario || !usuario.ativo) throw new UnauthorizedError('Usuário inativo ou inexistente.', 'TOKEN_INVALIDO');
    // Perfil e lotação vêm do banco: mudanças de permissão valem na hora.
    req.usuario = { id: usuario.id, perfil: usuario.perfil, unidadeId: usuario.unidadeId };
    next();
  } catch (err) {
    next(err);
  }
}

/** Autorização por perfil (RBAC). */
export function autorizar(...perfis: Perfil[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.usuario) return next(new UnauthorizedError());
    if (!perfis.includes(req.usuario.perfil)) {
      return next(new ForbiddenError(`Acesso permitido apenas para: ${perfis.join(', ')}.`));
    }
    next();
  };
}
