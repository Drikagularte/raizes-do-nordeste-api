import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import type { Perfil } from '../../domain/shared/enums';

/** Dados mínimos carregados no access token (sem dados pessoais além do id). */
export interface TokenPayload {
  sub: number;
  perfil: Perfil;
  unidadeId: number | null;
}

export function gerarAccessToken(payload: TokenPayload): string {
  return jwt.sign({ perfil: payload.perfil, unidadeId: payload.unidadeId }, env.JWT_SECRET, {
    subject: String(payload.sub),
    expiresIn: env.JWT_EXPIRES_IN,
    issuer: 'raizes-do-nordeste-api',
    algorithm: 'HS256',
  });
}

export function verificarAccessToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    issuer: 'raizes-do-nordeste-api',
    algorithms: ['HS256'],
  }) as jwt.JwtPayload;
  return { sub: Number(decoded.sub), perfil: decoded.perfil as Perfil, unidadeId: (decoded.unidadeId as number | null) ?? null };
}

/** Refresh token opaco (aleatório); no banco guardamos apenas o SHA-256 dele. */
export function gerarRefreshToken(): string {
  return crypto.randomBytes(48).toString('base64url');
}

export function sha256(valor: string): string {
  return crypto.createHash('sha256').update(valor).digest('hex');
}

export function hmacSha256(conteudo: string, segredo: string): string {
  return crypto.createHmac('sha256', segredo).update(conteudo).digest('hex');
}

/** Comparação em tempo constante (evita timing attack na verificação de assinatura). */
export function iguaisEmTempoConstante(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
