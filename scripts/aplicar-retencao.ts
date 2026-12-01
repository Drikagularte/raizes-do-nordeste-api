/**
 * Rotina de retenção (LGPD art. 15/16 - término do tratamento).
 * Pensada para rodar diariamente (cron/agendador). Remove:
 *  - registros de auditoria mais antigos que AUDIT_RETENTION_DAYS;
 *  - refresh tokens expirados ou revogados há mais de 30 dias.
 * Pedidos e pagamentos NÃO são apagados (obrigação fiscal); titulares que pediram
 * exclusão já foram anonimizados via DELETE /usuarios/me.
 * Uso: npm run lgpd:retencao
 */
import { env } from '../src/config/env';
import { prisma } from '../src/infrastructure/database/prisma';

async function main() {
  const agora = Date.now();
  const limiteAuditoria = new Date(agora - env.AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const limiteTokens = new Date(agora - 30 * 24 * 60 * 60 * 1000);

  const auditoria = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: limiteAuditoria } } });
  const tokens = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date(agora) } }, { revokedAt: { lt: limiteTokens } }] },
  });

  console.log(`Retenção aplicada: ${auditoria.count} registro(s) de auditoria anteriores a ${limiteAuditoria.toISOString()} e ${tokens.count} refresh token(s) removidos.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
