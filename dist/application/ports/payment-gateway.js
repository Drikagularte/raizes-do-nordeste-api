"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GatewayTransientError = void 0;
/** Falha transitória de comunicação (timeout, 5xx). Pode ser repetida com segurança. */
class GatewayTransientError extends Error {
    tentativas;
    constructor(message, tentativas = 1) {
        super(message);
        this.tentativas = tentativas;
        this.name = 'GatewayTransientError';
    }
}
exports.GatewayTransientError = GatewayTransientError;
//# sourceMappingURL=payment-gateway.js.map