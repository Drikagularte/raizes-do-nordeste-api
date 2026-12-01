import pino from 'pino';
import { env, isTest } from '../../config/env';

/**
 * Logger estruturado (JSON). Campos sensíveis são mascarados automaticamente
 * (redaction) para que senhas, tokens e cabeçalhos de autorização nunca
 * apareçam em log — requisito de segurança/LGPD.
 */
export const logger = pino({
  level: isTest ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-webhook-signature"]',
      '*.senha',
      '*.senhaAtual',
      '*.novaSenha',
      '*.senhaHash',
      '*.password',
      '*.accessToken',
      '*.refreshToken',
      '*.token',
    ],
    censor: '[REDACTED]',
  },
  transport:
    env.NODE_ENV === 'development'
      ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' } }
      : undefined,
});
