"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SIMULACOES_PAGAMENTO = exports.TIPOS_DESCONTO = exports.TIPOS_CONSENTIMENTO = exports.TIPOS_MOVIMENTACAO_MANUAL = exports.STATUS_PAGAMENTO = exports.FORMAS_PAGAMENTO = exports.STATUS_PEDIDO = exports.CANAIS_PEDIDO = exports.PERFIS_FUNCIONARIO = exports.PERFIS = void 0;
/**
 * Enumerações do domínio. São a fonte da verdade usada pela validação (Zod),
 * pela documentação OpenAPI e pelas regras de negócio. Os mesmos valores existem
 * como ENUM no schema do Prisma (prisma/schema.prisma).
 */
exports.PERFIS = ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA', 'CLIENTE'];
/** Perfis de funcionários (atuam vinculados a uma unidade, exceto ADMIN). */
exports.PERFIS_FUNCIONARIO = ['GERENTE', 'ATENDENTE', 'COZINHA'];
exports.CANAIS_PEDIDO = ['APP', 'TOTEM', 'BALCAO', 'PICKUP', 'WEB'];
exports.STATUS_PEDIDO = [
    'AGUARDANDO_PAGAMENTO',
    'PAGAMENTO_RECUSADO',
    'PAGO',
    'EM_PREPARO',
    'PRONTO',
    'ENTREGUE',
    'CANCELADO',
];
exports.FORMAS_PAGAMENTO = ['MOCK', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO'];
exports.STATUS_PAGAMENTO = ['PENDENTE', 'APROVADO', 'RECUSADO', 'ERRO', 'ESTORNADO'];
exports.TIPOS_MOVIMENTACAO_MANUAL = ['ENTRADA', 'SAIDA'];
exports.TIPOS_CONSENTIMENTO = ['FIDELIDADE', 'MARKETING'];
exports.TIPOS_DESCONTO = ['PERCENTUAL', 'VALOR_FIXO'];
/** Cenários que o gateway de pagamento simulado (mock) sabe reproduzir. */
exports.SIMULACOES_PAGAMENTO = ['APROVADO', 'RECUSADO', 'PENDENTE', 'INSTAVEL', 'INDISPONIVEL'];
//# sourceMappingURL=enums.js.map