"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const app_1 = require("./app");
const env_1 = require("./config/env");
const prisma_1 = require("./infrastructure/database/prisma");
const logger_1 = require("./infrastructure/logging/logger");
const pedido_service_1 = require("./application/services/pedido.service");
const app = (0, app_1.criarApp)();
const server = app.listen(env_1.env.PORT, () => {
    logger_1.logger.info(`API Raízes do Nordeste rodando em http://localhost:${env_1.env.PORT}`);
    logger_1.logger.info(`Swagger UI: http://localhost:${env_1.env.PORT}/docs  |  OpenAPI JSON: http://localhost:${env_1.env.PORT}/openapi.json`);
});
/** Job periódico: expira reservas de pedidos não pagos e pagamentos PENDENTE sem confirmação. */
const jobExpiracao = setInterval(() => {
    pedido_service_1.pedidoService
        .expirarReservas()
        .then((r) => {
        if (r.pedidosExpirados || r.pagamentosExpirados)
            logger_1.logger.info(r, 'Reservas expiradas');
    })
        .catch((err) => logger_1.logger.error({ err }, 'Falha no job de expiração de reservas'));
}, 60_000);
jobExpiracao.unref();
/** Encerramento gracioso: termina requisições em andamento e fecha o pool do banco. */
function encerrar(sinal) {
    logger_1.logger.info(`${sinal} recebido, encerrando...`);
    server.close(async () => {
        await prisma_1.prisma.$disconnect();
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
//# sourceMappingURL=server.js.map