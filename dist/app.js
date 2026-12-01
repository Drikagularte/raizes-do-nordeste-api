"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registry = void 0;
exports.criarApp = criarApp;
require("./api/docs/zod-pt-br");
const cors_1 = __importDefault(require("cors"));
const express_1 = __importStar(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const pino_http_1 = __importDefault(require("pino-http"));
const swagger_ui_express_1 = __importDefault(require("swagger-ui-express"));
const openapi_1 = require("./api/docs/openapi");
const registry_1 = require("./api/docs/registry");
Object.defineProperty(exports, "registry", { enumerable: true, get: function () { return registry_1.registry; } });
const route_1 = require("./api/http/route");
const error_handler_1 = require("./api/middlewares/error-handler");
const rate_limit_1 = require("./api/middlewares/rate-limit");
const auth_usuarios_routes_1 = require("./api/routes/auth-usuarios.routes");
const catalogo_routes_1 = require("./api/routes/catalogo.routes");
const pedidos_pagamentos_routes_1 = require("./api/routes/pedidos-pagamentos.routes");
const pagamento_service_1 = require("./application/services/pagamento.service");
const env_1 = require("./config/env");
const prisma_1 = require("./infrastructure/database/prisma");
const logger_1 = require("./infrastructure/logging/logger");
const mock_payment_gateway_1 = require("./infrastructure/payment/mock-payment-gateway");
const resilient_payment_gateway_1 = require("./infrastructure/payment/resilient-payment-gateway");
/**
 * Composition root: monta as dependências (gateway de pagamento resiliente + mock)
 * e registra middlewares, rotas, Swagger e o tratamento padronizado de erros.
 */
function criarApp(opcoes = {}) {
    const gateway = opcoes.gateway ?? new resilient_payment_gateway_1.ResilientPaymentGateway(new mock_payment_gateway_1.MockPaymentGateway(env_1.isTest ? 0 : 30), env_1.env.PAYMENT_TIMEOUT_MS, env_1.env.PAYMENT_MAX_RETRIES, env_1.isTest ? 5 : 100);
    const pagamentoService = (0, pagamento_service_1.criarPagamentoService)(gateway);
    const app = (0, express_1.default)();
    app.disable('x-powered-by');
    app.set('trust proxy', 'loopback');
    app.use(error_handler_1.requestId);
    app.use((0, pino_http_1.default)({
        logger: logger_1.logger,
        genReqId: (req) => req.requestId ?? '',
        customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
        serializers: { req: (req) => ({ id: req.id, method: req.method, url: req.url }) },
    }));
    app.use((0, helmet_1.default)({ contentSecurityPolicy: false }));
    app.use((0, cors_1.default)({ exposedHeaders: ['X-Request-Id', 'Location', 'Idempotent-Replay'] }));
    app.use(rate_limit_1.limiteGlobal);
    app.use(express_1.default.json({
        limit: '100kb',
        verify: (req, _res, buf) => {
            req.rawBody = buf; // necessário para validar a assinatura do webhook
        },
    }));
    const sistema = (0, express_1.Router)();
    (0, route_1.definirRota)(sistema, {
        method: 'get',
        path: '/health',
        tag: 'Sistema',
        summary: 'Verificar saúde da API e do banco',
        auth: 'publico',
        success: { status: 200, description: 'API operacional', schema: registry_1.z.object({ status: registry_1.z.string(), banco: registry_1.z.string(), timestamp: registry_1.z.string() }) },
        handler: async () => {
            await prisma_1.prisma.$queryRaw `SELECT 1`;
            return { status: 'ok', banco: 'ok', timestamp: new Date().toISOString() };
        },
    });
    const { pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter } = (0, pedidos_pagamentos_routes_1.criarPedidosPagamentosRouters)(pagamentoService);
    app.use(sistema, auth_usuarios_routes_1.authRouter, auth_usuarios_routes_1.usuariosRouter, catalogo_routes_1.unidadesRouter, catalogo_routes_1.produtosRouter, catalogo_routes_1.estoqueRouter, catalogo_routes_1.promocoesRouter, pedidosRouter, pagamentosRouter, fidelidadeRouter, auditoriaRouter);
    // Documentação: Swagger UI em /docs e o JSON OpenAPI em /openapi.json
    const documento = (0, openapi_1.gerarOpenApi)();
    app.get('/openapi.json', (_req, res) => res.json(documento));
    app.use('/docs', swagger_ui_express_1.default.serve, swagger_ui_express_1.default.setup(documento, { customSiteTitle: 'API Raízes do Nordeste', swaggerOptions: { persistAuthorization: true } }));
    app.get('/', (_req, res) => res.redirect('/docs'));
    app.use(error_handler_1.naoEncontrado);
    app.use(error_handler_1.tratarErros);
    return app;
}
//# sourceMappingURL=app.js.map