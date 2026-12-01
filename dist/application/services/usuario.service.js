"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.usuarioService = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const fidelidade_1 = require("../../domain/fidelidade/fidelidade");
const enums_1 = require("../../domain/shared/enums");
const errors_1 = require("../../domain/shared/errors");
const lgpd_1 = require("../../domain/usuario/lgpd");
const audit_logger_1 = require("../../infrastructure/audit/audit-logger");
const prisma_1 = require("../../infrastructure/database/prisma");
const password_1 = require("../../infrastructure/security/password");
const pedido_service_1 = require("./pedido.service");
const mappers_1 = require("../mappers");
const contexto_1 = require("../contexto");
const mappers_2 = require("../mappers");
const VERSOES_TERMO = {
    FIDELIDADE: fidelidade_1.FIDELIDADE.VERSAO_TERMO,
    MARKETING: 'marketing-v1.0',
};
async function buscarAtivo(id) {
    const usuario = await prisma_1.prisma.usuario.findUnique({ where: { id } });
    if (!usuario || !usuario.ativo)
        throw new errors_1.NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
    return usuario;
}
async function consentimentosAtuais(usuarioId) {
    const registros = await prisma_1.prisma.consentimento.findMany({ where: { usuarioId }, orderBy: { id: 'desc' } });
    const atual = (tipo) => {
        const r = registros.find((c) => c.tipo === tipo);
        return { concedido: r?.concedido ?? false, versaoTermo: r?.versaoTermo ?? VERSOES_TERMO[tipo], atualizadoEm: r?.createdAt ?? null };
    };
    return { fidelidade: atual('FIDELIDADE'), marketing: atual('MARKETING') };
}
exports.usuarioService = {
    async me(id) {
        return (0, mappers_2.usuarioPublico)(await buscarAtivo(id));
    },
    async atualizarMe(id, input, ctx) {
        const usuario = await buscarAtivo(id);
        const data = {};
        if (input.nome !== undefined)
            data.nome = input.nome;
        if (input.telefone !== undefined)
            data.telefone = input.telefone;
        if (input.novaSenha) {
            if (!input.senhaAtual || !(await (0, password_1.compararSenha)(input.senhaAtual, usuario.senhaHash))) {
                throw new errors_1.ValidationError('Senha atual incorreta.', [{ field: 'senhaAtual', issue: 'Informe a senha atual correta para trocar a senha.' }], 'SENHA_ATUAL_INCORRETA');
            }
            data.senhaHash = await (0, password_1.hashSenha)(input.novaSenha);
        }
        const atualizado = await prisma_1.prisma.$transaction(async (tx) => {
            const u = await tx.usuario.update({ where: { id }, data });
            if (data.senhaHash) {
                // Troca de senha encerra as sessões abertas (refresh tokens).
                await tx.refreshToken.updateMany({ where: { usuarioId: id, revokedAt: null }, data: { revokedAt: new Date() } });
            }
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'USUARIO_ATUALIZADO', entidade: 'Usuario', entidadeId: id, detalhes: { campos: Object.keys(data).map((c) => (c === 'senhaHash' ? 'senha' : c)) } }, tx);
            return u;
        });
        return (0, mappers_2.usuarioPublico)(atualizado);
    },
    async consentimentos(id) {
        await buscarAtivo(id);
        return consentimentosAtuais(id);
    },
    async atualizarConsentimentos(id, input, ctx) {
        await buscarAtivo(id);
        await prisma_1.prisma.$transaction(async (tx) => {
            const mudancas = [];
            if (input.fidelidade !== undefined)
                mudancas.push({ tipo: 'FIDELIDADE', concedido: input.fidelidade });
            if (input.marketing !== undefined)
                mudancas.push({ tipo: 'MARKETING', concedido: input.marketing });
            for (const m of mudancas) {
                await tx.consentimento.create({
                    data: { usuarioId: id, tipo: m.tipo, concedido: m.concedido, versaoTermo: VERSOES_TERMO[m.tipo], ip: ctx.ip ?? null },
                });
            }
            if (input.fidelidade !== undefined) {
                await tx.usuario.update({ where: { id }, data: { consentimentoFidelidade: input.fidelidade } });
            }
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'CONSENTIMENTO_ALTERADO', entidade: 'Usuario', entidadeId: id, detalhes: { ...input } }, tx);
        });
        return consentimentosAtuais(id);
    },
    /** LGPD art. 18, II e V: acesso e portabilidade dos dados do titular. */
    async exportarDados(id, ctx) {
        const usuario = await buscarAtivo(id);
        const [consentimentos, pedidos, transacoes] = await Promise.all([
            prisma_1.prisma.consentimento.findMany({ where: { usuarioId: id }, orderBy: { id: 'asc' } }),
            prisma_1.prisma.pedido.findMany({
                where: { clienteId: id },
                orderBy: { id: 'asc' },
                select: { id: true, unidadeId: true, canalPedido: true, status: true, total: true, createdAt: true },
            }),
            prisma_1.prisma.transacaoFidelidade.findMany({ where: { usuarioId: id }, orderBy: { id: 'asc' } }),
        ]);
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'DADOS_EXPORTADOS', entidade: 'Usuario', entidadeId: id });
        return {
            geradoEm: new Date().toISOString(),
            titular: (0, mappers_2.usuarioPublico)(usuario),
            consentimentos: consentimentos.map((c) => ({ tipo: c.tipo, concedido: c.concedido, versaoTermo: c.versaoTermo, data: c.createdAt })),
            pedidos: pedidos.map((p) => ({ ...p, total: Number(p.total) })),
            fidelidade: transacoes.map((t) => ({ tipo: t.tipo, pontos: t.pontos, descricao: t.descricao, data: t.createdAt })),
        };
    },
    /**
     * LGPD art. 18, IV/VI: eliminação via anonimização. Os pedidos são mantidos
     * (obrigação legal/fiscal), mas deixam de identificar o titular.
     */
    async anonimizar(id, ctx) {
        await buscarAtivo(id);
        const emAndamento = await prisma_1.prisma.pedido.count({ where: { clienteId: id, status: { in: ['PAGO', 'EM_PREPARO', 'PRONTO'] } } });
        if (emAndamento > 0) {
            throw new errors_1.ConflictError('PEDIDOS_EM_ANDAMENTO', 'Existem pedidos pagos em andamento. Tente novamente após a entrega.');
        }
        const pagamentoPendente = await prisma_1.prisma.pagamento.count({ where: { status: 'PENDENTE', pedido: { clienteId: id } } });
        if (pagamentoPendente > 0) {
            throw new errors_1.ConflictError('PAGAMENTO_EM_PROCESSAMENTO', 'Há um pagamento aguardando confirmação do provedor. Tente novamente em alguns minutos.');
        }
        // Pedidos ainda não pagos são cancelados antes (devolve estoque e pontos), para que nada
        // seja cobrado depois de a conta deixar de identificar o titular.
        const naoPagos = await prisma_1.prisma.pedido.findMany({ where: { clienteId: id, status: { in: ['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO'] } }, include: mappers_1.PEDIDO_INCLUDE });
        for (const pedido of naoPagos) {
            await (0, pedido_service_1.cancelarComCompensacao)(pedido, 'Cancelado pela exclusão da conta do titular (LGPD).', id, (0, contexto_1.contextoAuditoria)(ctx));
        }
        const senhaAleatoria = await (0, password_1.hashSenha)(node_crypto_1.default.randomBytes(32).toString('hex'));
        await prisma_1.prisma.$transaction(async (tx) => {
            await tx.usuario.update({
                where: { id },
                data: {
                    ...(0, lgpd_1.dadosAnonimizados)(id),
                    senhaHash: senhaAleatoria,
                    ativo: false,
                    anonimizadoEm: new Date(),
                    consentimentoFidelidade: false,
                    saldoPontos: 0,
                },
            });
            await tx.refreshToken.updateMany({ where: { usuarioId: id, revokedAt: null }, data: { revokedAt: new Date() } });
            await tx.consentimento.createMany({
                data: ['FIDELIDADE', 'MARKETING'].map((tipo) => ({ usuarioId: id, tipo, concedido: false, versaoTermo: VERSOES_TERMO[tipo], ip: ctx.ip ?? null })),
            });
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'USUARIO_ANONIMIZADO', entidade: 'Usuario', entidadeId: id }, tx);
        });
    },
    async listar(filtros) {
        const where = filtros.perfil ? { perfil: filtros.perfil } : {};
        const [itens, total] = await Promise.all([
            prisma_1.prisma.usuario.findMany({ where, orderBy: { id: 'asc' }, ...(0, contexto_1.skipTake)(filtros) }),
            prisma_1.prisma.usuario.count({ where }),
        ]);
        return (0, contexto_1.paginar)(itens.map(mappers_2.usuarioMascarado), total, filtros);
    },
    /** Acesso a dados pessoais completos por funcionário: sempre auditado. */
    async obterPorId(id, ctx) {
        // Leitura e registro na mesma transação: se a auditoria falhar, os dados não são entregues.
        const usuario = await prisma_1.prisma.$transaction(async (tx) => {
            const u = await tx.usuario.findUnique({ where: { id } });
            if (!u)
                throw new errors_1.NotFoundError('USUARIO_NAO_ENCONTRADO', 'Usuário não encontrado.');
            await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'DADOS_PESSOAIS_ACESSADOS', entidade: 'Usuario', entidadeId: id, detalhes: { finalidade: 'atendimento/suporte' } }, tx);
            return u;
        });
        return (0, mappers_2.usuarioPublico)(usuario);
    },
    async criarFuncionario(input, ctx) {
        const email = input.email.toLowerCase();
        if (enums_1.PERFIS_FUNCIONARIO.includes(input.perfil) && !input.unidadeId) {
            throw new errors_1.ValidationError('Funcionário de unidade precisa de lotação.', [{ field: 'unidadeId', issue: `Obrigatório para o perfil ${input.perfil}.` }]);
        }
        if (input.unidadeId && !(await prisma_1.prisma.unidade.findUnique({ where: { id: input.unidadeId } }))) {
            throw new errors_1.NotFoundError('UNIDADE_NAO_ENCONTRADA', 'Unidade não encontrada.', [{ field: 'unidadeId', issue: 'Inexistente.' }]);
        }
        if (await prisma_1.prisma.usuario.findUnique({ where: { email } })) {
            throw new errors_1.ConflictError('EMAIL_JA_CADASTRADO', 'Já existe uma conta com este e-mail.', [{ field: 'email', issue: 'E-mail já cadastrado.' }]);
        }
        const usuario = await prisma_1.prisma.usuario.create({
            data: {
                nome: input.nome,
                email,
                senhaHash: await (0, password_1.hashSenha)(input.senha),
                telefone: input.telefone ?? null,
                perfil: input.perfil,
                unidadeId: enums_1.PERFIS_FUNCIONARIO.includes(input.perfil) ? input.unidadeId : (input.unidadeId ?? null),
            },
        });
        await (0, audit_logger_1.registrarAuditoria)((0, contexto_1.contextoAuditoria)(ctx), { acao: 'USUARIO_CRIADO', entidade: 'Usuario', entidadeId: usuario.id, detalhes: { perfil: usuario.perfil, unidadeId: usuario.unidadeId } });
        return (0, mappers_2.usuarioPublico)(usuario);
    },
};
//# sourceMappingURL=usuario.service.js.map