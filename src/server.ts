import { criarApp } from './app';
import { env } from './config/env';
import { prisma } from './infrastructure/database/prisma';
import { logger } from './infrastructure/logging/logger';
import { pedidoService } from './application/services/pedido.service';

const app = criarApp();

const server = app.listen(env.PORT, () => {
  logger.info(`API Raízes do Nordeste rodando em http://localhost:${env.PORT}`);
  logger.info(`Swagger UI: http://localhost:${env.PORT}/docs  |  OpenAPI JSON: http://localhost:${env.PORT}/openapi.json`);
});

/** Job periódico: expira reservas de pedidos não pagos e pagamentos PENDENTE sem confirmação. */
const jobExpiracao = setInterval(() => {
  pedidoService
    .expirarReservas()
    .then((r) => {
      if (r.pedidosExpirados || r.pagamentosExpirados) logger.info(r, 'Reservas expiradas');
    })
    .catch((err) => logger.error({ err }, 'Falha no job de expiração de reservas'));
}, 60_000);
jobExpiracao.unref();

/** Encerramento gracioso: termina requisições em andamento e fecha o pool do banco. */
function encerrar(sinal: string) {
  logger.info(`${sinal} recebido, encerrando...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => encerrar('SIGINT'));
process.on('SIGTERM', () => encerrar('SIGTERM'));
