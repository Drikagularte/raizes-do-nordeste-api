import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { AppError, type ErrorDetail } from '../../domain/shared/errors';
import { logger } from '../../infrastructure/logging/logger';

/** Gera/propaga um identificador de correlação por requisição (header X-Request-Id). */
export function requestId(req: Request, res: Response, next: NextFunction) {
  const recebido = req.header('x-request-id');
  const id = recebido && /^[\w-]{8,64}$/.test(recebido) ? recebido : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}

export function corpoErro(req: Request, error: string, message: string, details: ErrorDetail[] = []) {
  return {
    error,
    message,
    details,
    timestamp: new Date().toISOString(),
    path: req.originalUrl.split('?')[0],
    requestId: req.requestId ?? '',
  };
}

export function naoEncontrado(req: Request, res: Response) {
  res.status(404).json(corpoErro(req, 'ROTA_NAO_ENCONTRADA', `Rota ${req.method} ${req.originalUrl.split('?')[0]} não existe.`));
}

/** Converte QUALQUER erro no JSON padronizado. Erros inesperados não vazam detalhes internos. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function tratarErros(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    if (err.status >= 500) logger.warn({ requestId: req.requestId, code: err.code }, err.message);
    return res.status(err.status).json(corpoErro(req, err.code, err.message, err.details));
  }

  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.parse.failed') {
    return res.status(400).json(corpoErro(req, 'JSON_INVALIDO', 'O corpo da requisição não é um JSON válido.'));
  }
  if (e?.type === 'charset.unsupported' || e?.type === 'encoding.unsupported') {
    return res.status(415).json(corpoErro(req, 'MIDIA_NAO_SUPORTADA', 'Codificação do corpo não suportada. Envie JSON em UTF-8.'));
  }
  if (e?.type === 'entity.too.large') {
    return res.status(413).json(corpoErro(req, 'PAYLOAD_MUITO_GRANDE', 'O corpo da requisição excede o tamanho máximo permitido.'));
  }
  if (err instanceof Prisma.PrismaClientValidationError) {
    return res.status(422).json(corpoErro(req, 'VALIDACAO_FALHOU', 'Um ou mais valores estão fora do intervalo aceito.'));
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json(corpoErro(req, 'REGISTRO_DUPLICADO', 'Já existe um registro com estes dados únicos.'));
    if (err.code === 'P2025') return res.status(404).json(corpoErro(req, 'RECURSO_NAO_ENCONTRADO', 'Recurso não encontrado.'));
  }

  logger.error({ err, requestId: req.requestId, path: req.originalUrl }, 'Erro não tratado');
  return res.status(500).json(corpoErro(req, 'ERRO_INTERNO', 'Erro inesperado. Informe o requestId ao suporte.'));
}
