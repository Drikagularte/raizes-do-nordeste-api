"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResilientPaymentGateway = void 0;
const payment_gateway_1 = require("../../application/ports/payment-gateway");
const logger_1 = require("../logging/logger");
/**
 * Decorator de resiliência para qualquer PaymentGateway (tolerância a falhas):
 *  - timeout por chamada (o pedido não fica preso esperando o provedor);
 *  - retry com backoff exponencial SOMENTE para falhas transitórias;
 *  - a mesma idempotencyKey é reenviada em cada tentativa, então o provedor
 *    não cobra duas vezes se a primeira chamada tiver sido processada.
 */
class ResilientPaymentGateway {
    inner;
    timeoutMs;
    maxRetries;
    backoffBaseMs;
    constructor(inner, timeoutMs, maxRetries, backoffBaseMs = 50) {
        this.inner = inner;
        this.timeoutMs = timeoutMs;
        this.maxRetries = maxRetries;
        this.backoffBaseMs = backoffBaseMs;
    }
    async autorizar(s) {
        let ultimoErro;
        for (let tentativa = 1; tentativa <= this.maxRetries + 1; tentativa++) {
            try {
                const resposta = await this.comTimeout(this.inner.autorizar(s));
                return { ...resposta, tentativasGateway: tentativa };
            }
            catch (err) {
                ultimoErro = err;
                if (!(err instanceof payment_gateway_1.GatewayTransientError))
                    throw err;
                logger_1.logger.warn({ pagamentoId: s.pagamentoId, tentativa, motivo: err.message }, 'Falha transitória no gateway de pagamento');
                if (tentativa <= this.maxRetries) {
                    await new Promise((r) => setTimeout(r, this.backoffBaseMs * 2 ** (tentativa - 1)));
                }
            }
        }
        const msg = ultimoErro instanceof Error ? ultimoErro.message : 'Erro desconhecido';
        throw new payment_gateway_1.GatewayTransientError(msg, this.maxRetries + 1);
    }
    comTimeout(promise) {
        let timer;
        const timeout = new Promise((_, reject) => {
            timer = setTimeout(() => reject(new payment_gateway_1.GatewayTransientError(`Tempo limite de ${this.timeoutMs} ms excedido.`)), this.timeoutMs);
        });
        return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
    }
}
exports.ResilientPaymentGateway = ResilientPaymentGateway;
//# sourceMappingURL=resilient-payment-gateway.js.map