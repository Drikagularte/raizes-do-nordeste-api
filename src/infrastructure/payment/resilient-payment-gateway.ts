import {
  GatewayTransientError,
  type PaymentGateway,
  type RespostaGateway,
  type SolicitacaoPagamento,
} from '../../application/ports/payment-gateway';
import { logger } from '../logging/logger';

/**
 * Decorator de resiliência para qualquer PaymentGateway (tolerância a falhas):
 *  - timeout por chamada (o pedido não fica preso esperando o provedor);
 *  - retry com backoff exponencial SOMENTE para falhas transitórias;
 *  - a mesma idempotencyKey é reenviada em cada tentativa, então o provedor
 *    não cobra duas vezes se a primeira chamada tiver sido processada.
 */
export class ResilientPaymentGateway implements PaymentGateway {
  constructor(
    private readonly inner: PaymentGateway,
    private readonly timeoutMs: number,
    private readonly maxRetries: number,
    private readonly backoffBaseMs = 50,
  ) {}

  async autorizar(s: SolicitacaoPagamento): Promise<RespostaGateway> {
    let ultimoErro: unknown;
    for (let tentativa = 1; tentativa <= this.maxRetries + 1; tentativa++) {
      try {
        const resposta = await this.comTimeout(this.inner.autorizar(s));
        return { ...resposta, tentativasGateway: tentativa };
      } catch (err) {
        ultimoErro = err;
        if (!(err instanceof GatewayTransientError)) throw err;
        logger.warn({ pagamentoId: s.pagamentoId, tentativa, motivo: err.message }, 'Falha transitória no gateway de pagamento');
        if (tentativa <= this.maxRetries) {
          await new Promise((r) => setTimeout(r, this.backoffBaseMs * 2 ** (tentativa - 1)));
        }
      }
    }
    const msg = ultimoErro instanceof Error ? ultimoErro.message : 'Erro desconhecido';
    throw new GatewayTransientError(msg, this.maxRetries + 1);
  }

  private comTimeout<T>(promise: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new GatewayTransientError(`Tempo limite de ${this.timeoutMs} ms excedido.`)), this.timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
}
