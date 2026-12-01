"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registrarAuditoria = registrarAuditoria;
const prisma_1 = require("../database/prisma");
const logger_1 = require("../logging/logger");
async function registrarAuditoria(ctx, evento, db = prisma_1.prisma) {
    try {
        await db.auditLog.create({
            data: {
                usuarioId: ctx.usuarioId ?? null,
                perfil: ctx.perfil ?? null,
                acao: evento.acao,
                entidade: evento.entidade,
                entidadeId: evento.entidadeId != null ? String(evento.entidadeId) : null,
                detalhes: evento.detalhes ? JSON.stringify(evento.detalhes) : null,
                ip: ctx.ip ?? null,
                requestId: ctx.requestId ?? null,
            },
        });
    }
    catch (err) {
        // Dentro de transação o erro deve propagar (rollback); fora dela não derruba a requisição.
        if (db !== prisma_1.prisma)
            throw err;
        logger_1.logger.error({ err, evento }, 'Falha ao gravar auditoria');
    }
}
//# sourceMappingURL=audit-logger.js.map