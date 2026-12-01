"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.limiteAuth = exports.limiteGlobal = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const env_1 = require("../../config/env");
const error_handler_1 = require("./error-handler");
const handler = (req, res) => res.status(429).json((0, error_handler_1.corpoErro)(req, 'MUITAS_REQUISICOES', 'Limite de requisições excedido. Aguarde e tente novamente.'));
/** Limite global por IP (proteção básica contra abuso em horário de pico). */
exports.limiteGlobal = (0, express_rate_limit_1.default)({
    windowMs: 60_000,
    limit: 600,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env_1.isTest,
    handler,
});
/** Limite mais rígido para login/cadastro (mitiga força bruta de senha). */
exports.limiteAuth = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60_000,
    limit: 30,
    // Só tentativas que falham (4xx/5xx) contam: protege contra força bruta sem bloquear uso legítimo.
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => env_1.isTest,
    handler,
});
//# sourceMappingURL=rate-limit.js.map