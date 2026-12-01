import './api/docs/zod-pt-br';
import cors from 'cors';
import express, { type Express, Router } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { gerarOpenApi } from './api/docs/openapi';
import { registry, z } from './api/docs/registry';
import { definirRota } from './api/http/route';
import { naoEncontrado, requestId, tratarErros } from './api/middlewares/error-handler';
import { limiteGlobal } from './api/middlewares/rate-limit';
import { authRouter, usuariosRouter } from './api/routes/auth-usuarios.routes';
import { estoqueRouter, produtosRouter, promocoesRouter, unidadesRouter } from './api/routes/catalogo.routes';
import { criarPedidosPagamentosRouters } from './api/routes/pedidos-pagamentos.routes';
import type { PaymentGateway } from './application/ports/payment-gateway';
import { criarPagamentoService } from './application/services/pagamento.service';
import { env, isTest } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { logger } from './infrastructure/logging/logger';
import { MockPaymentGateway } from './infrastructure/payment/mock-payment-gateway';
import { ResilientPaymentGateway } from './infrastructure/payment/resilient-payment-gateway';

/**
 * Composition root: monta as dependências (gateway de pagamento resiliente + mock)
 * e registra middlewares, rotas, Swagger e o tratamento padronizado de erros.
 */
export function criarApp(opcoes: { gateway?: PaymentGateway } = {}): Express {
  const gateway =
    opcoes.gateway ?? new ResilientPaymentGateway(new MockPaymentGateway(isTest ? 0 : 30), env.PAYMENT_TIMEOUT_MS, env.PAYMENT_MAX_RETRIES, isTest ? 5 : 100);
  const pagamentoService = criarPagamentoService(gateway);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId ?? '',
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      serializers: { req: (req) => ({ id: req.id, method: req.method, url: req.url }) },
    }),
  );
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({ exposedHeaders: ['X-Request-Id', 'Location', 'Idempotent-Replay'] }));
  app.use(limiteGlobal);
  app.use(
    express.json({
      limit: '100kb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf; // necessário para validar a assinatura do webhook
      },
    }),
  );

  const sistema = Router();
  definirRota(sistema, {
    method: 'get',
    path: '/health',
    tag: 'Sistema',
    summary: 'Verificar saúde da API e do banco',
    auth: 'publico',
    success: { status: 200, description: 'API operacional', schema: z.object({ status: z.string(), banco: z.string(), timestamp: z.string() }) },
    handler: async () => {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', banco: 'ok', timestamp: new Date().toISOString() };
    },
  });

  const { pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter } = criarPedidosPagamentosRouters(pagamentoService);
  app.use(sistema, authRouter, usuariosRouter, unidadesRouter, produtosRouter, estoqueRouter, promocoesRouter, pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter);

  // Documentação: Swagger UI em /docs e o JSON OpenAPI em /openapi.json
  const documento = gerarOpenApi();
  app.get('/openapi.json', (_req, res) => res.json(documento));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(documento, { customSiteTitle: 'API Raízes do Nordeste', swaggerOptions: { persistAuthorization: true } }));
  app.get('/', (_req, res) => res.redirect('/docs'));

  app.use(naoEncontrado);
  app.use(tratarErros);
  return app;
}

export { registry };
