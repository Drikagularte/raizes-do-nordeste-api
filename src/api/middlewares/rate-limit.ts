import type { Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { isTest } from '../../config/env';
import { corpoErro } from './error-handler';

const handler = (req: Request, res: Response) =>
  res.status(429).json(corpoErro(req, 'MUITAS_REQUISICOES', 'Limite de requisições excedido. Aguarde e tente novamente.'));

/** Limite global por IP (proteção básica contra abuso em horário de pico). */
export const limiteGlobal = rateLimit({
  windowMs: 60_000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => isTest,
  handler,
});

/** Limite mais rígido para login/cadastro (mitiga força bruta de senha). */
export const limiteAuth = rateLimit({
  windowMs: 15 * 60_000,
  limit: 30,
  // Só tentativas que falham (4xx/5xx) contam: protege contra força bruta sem bloquear uso legítimo.
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => isTest,
  handler,
});
