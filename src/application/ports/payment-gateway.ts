import type { FormaPagamento, SimulacaoPagamento } from '../../domain/shared/enums';

/**
 * Porta (Ports & Adapters) que isola a aplicação do provedor de pagamento.
 * Hoje a implementação é um mock (infrastructure/payment); trocar por um gateway
 * real exige apenas um novo adaptador, sem alterar os casos de uso.
 */
export interface SolicitacaoPagamento {
  pagamentoId: number;
  pedidoId: number;
  valorCents: number;
  formaPagamento: FormaPagamento;
  /** Chave de idempotência repassada ao provedor (evita cobrança em duplicidade). */
  idempotencyKey: string;
  /** Apenas para o mock: força o cenário a ser simulado. */
  simulacao?: SimulacaoPagamento;
}

export interface RespostaGateway {
  transacaoId: string;
  status: 'APROVADO' | 'RECUSADO' | 'PENDENTE';
  codigoRetorno: string;
  mensagem: string;
  processadoEm: string;
  /** Número de chamadas feitas até obter a resposta (inclui retries). */
  tentativasGateway?: number;
}

export interface PaymentGateway {
  autorizar(solicitacao: SolicitacaoPagamento): Promise<RespostaGateway>;
}

/** Falha transitória de comunicação (timeout, 5xx). Pode ser repetida com segurança. */
export class GatewayTransientError extends Error {
  constructor(message: string, public readonly tentativas = 1) {
    super(message);
    this.name = 'GatewayTransientError';
  }
}
