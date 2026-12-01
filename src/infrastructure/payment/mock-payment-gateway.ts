import crypto from 'node:crypto';
import {
  GatewayTransientError,
  type PaymentGateway,
  type RespostaGateway,
  type SolicitacaoPagamento,
} from '../../application/ports/payment-gateway';

/**
 * Gateway de pagamento SIMULADO. Nenhum pagamento real é feito e nenhum dado de
 * cartão é recebido. O cenário é escolhido pelo campo `simulacao`:
 *
 *  - APROVADO (padrão) -> autoriza a transação.
 *  - RECUSADO          -> recusa com código/mensagem de negócio (ex.: saldo insuficiente).
 *  - PENDENTE          -> aceita para processamento assíncrono; a confirmação chega
 *                         depois via webhook (POST /pagamentos/webhook).
 *  - INSTAVEL          -> falha transitória na 1ª chamada e aprova na seguinte
 *                         (demonstra o retry do ResilientPaymentGateway).
 *  - INDISPONIVEL      -> sempre falha (simula provedor fora do ar).
 */
export class MockPaymentGateway implements PaymentGateway {
  private readonly chamadasPorChave = new Map<string, number>();

  constructor(private readonly latenciaMs = 30) {}

  async autorizar(s: SolicitacaoPagamento): Promise<RespostaGateway> {
    const chamada = (this.chamadasPorChave.get(s.idempotencyKey) ?? 0) + 1;
    this.chamadasPorChave.set(s.idempotencyKey, chamada);
    if (this.chamadasPorChave.size > 10_000) {
      // Mantém o mapa limitado (descarta a chave mais antiga).
      this.chamadasPorChave.delete(this.chamadasPorChave.keys().next().value as string);
    }
    if (this.latenciaMs > 0) await new Promise((r) => setTimeout(r, this.latenciaMs));

    const simulacao = s.simulacao ?? 'APROVADO';
    const base = {
      transacaoId: `mock_${crypto.randomUUID()}`,
      processadoEm: new Date().toISOString(),
    };

    switch (simulacao) {
      case 'INDISPONIVEL':
        throw new GatewayTransientError('Gateway de pagamento indisponível (HTTP 503 simulado).');
      case 'INSTAVEL':
        if (chamada === 1) throw new GatewayTransientError('Falha de rede transitória (simulada).');
        return { ...base, status: 'APROVADO', codigoRetorno: '00', mensagem: 'Transação aprovada após nova tentativa.' };
      case 'RECUSADO':
        return { ...base, status: 'RECUSADO', codigoRetorno: '51', mensagem: 'Transação recusada pelo emissor: saldo/limite insuficiente.' };
      case 'PENDENTE':
        return { ...base, status: 'PENDENTE', codigoRetorno: '10', mensagem: 'Transação em processamento. Aguarde a confirmação (webhook).' };
      case 'APROVADO':
      default:
        return { ...base, status: 'APROVADO', codigoRetorno: '00', mensagem: 'Transação aprovada.' };
    }
  }
}
