/**
 * Enumerações do domínio. São a fonte da verdade usada pela validação (Zod),
 * pela documentação OpenAPI e pelas regras de negócio. Os mesmos valores existem
 * como ENUM no schema do Prisma (prisma/schema.prisma).
 */
export const PERFIS = ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA', 'CLIENTE'] as const;
export type Perfil = (typeof PERFIS)[number];

/** Perfis de funcionários (atuam vinculados a uma unidade, exceto ADMIN). */
export const PERFIS_FUNCIONARIO: readonly Perfil[] = ['GERENTE', 'ATENDENTE', 'COZINHA'];

export const CANAIS_PEDIDO = ['APP', 'TOTEM', 'BALCAO', 'PICKUP', 'WEB'] as const;
export type CanalPedido = (typeof CANAIS_PEDIDO)[number];

export const STATUS_PEDIDO = [
  'AGUARDANDO_PAGAMENTO',
  'PAGAMENTO_RECUSADO',
  'PAGO',
  'EM_PREPARO',
  'PRONTO',
  'ENTREGUE',
  'CANCELADO',
] as const;
export type StatusPedido = (typeof STATUS_PEDIDO)[number];

export const FORMAS_PAGAMENTO = ['MOCK', 'PIX', 'CARTAO_CREDITO', 'CARTAO_DEBITO'] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];

export const STATUS_PAGAMENTO = ['PENDENTE', 'APROVADO', 'RECUSADO', 'ERRO', 'ESTORNADO'] as const;
export type StatusPagamento = (typeof STATUS_PAGAMENTO)[number];

export const TIPOS_MOVIMENTACAO_MANUAL = ['ENTRADA', 'SAIDA'] as const;
export type TipoMovimentacaoManual = (typeof TIPOS_MOVIMENTACAO_MANUAL)[number];

export const TIPOS_CONSENTIMENTO = ['FIDELIDADE', 'MARKETING'] as const;
export type TipoConsentimento = (typeof TIPOS_CONSENTIMENTO)[number];

export const TIPOS_DESCONTO = ['PERCENTUAL', 'VALOR_FIXO'] as const;
export type TipoDesconto = (typeof TIPOS_DESCONTO)[number];

/** Cenários que o gateway de pagamento simulado (mock) sabe reproduzir. */
export const SIMULACOES_PAGAMENTO = ['APROVADO', 'RECUSADO', 'PENDENTE', 'INSTAVEL', 'INDISPONIVEL'] as const;
export type SimulacaoPagamento = (typeof SIMULACOES_PAGAMENTO)[number];
