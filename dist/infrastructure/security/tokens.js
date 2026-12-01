"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.gerarAccessToken = gerarAccessToken;
exports.verificarAccessToken = verificarAccessToken;
exports.gerarRefreshToken = gerarRefreshToken;
exports.sha256 = sha256;
exports.hmacSha256 = hmacSha256;
exports.iguaisEmTempoConstante = iguaisEmTempoConstante;
const node_crypto_1 = __importDefault(require("node:crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const env_1 = require("../../config/env");
function gerarAccessToken(payload) {
    return jsonwebtoken_1.default.sign({ perfil: payload.perfil, unidadeId: payload.unidadeId }, env_1.env.JWT_SECRET, {
        subject: String(payload.sub),
        expiresIn: env_1.env.JWT_EXPIRES_IN,
        issuer: 'raizes-do-nordeste-api',
        algorithm: 'HS256',
    });
}
function verificarAccessToken(token) {
    const decoded = jsonwebtoken_1.default.verify(token, env_1.env.JWT_SECRET, {
        issuer: 'raizes-do-nordeste-api',
        algorithms: ['HS256'],
    });
    return { sub: Number(decoded.sub), perfil: decoded.perfil, unidadeId: decoded.unidadeId ?? null };
}
/** Refresh token opaco (aleatório); no banco guardamos apenas o SHA-256 dele. */
function gerarRefreshToken() {
    return node_crypto_1.default.randomBytes(48).toString('base64url');
}
function sha256(valor) {
    return node_crypto_1.default.createHash('sha256').update(valor).digest('hex');
}
function hmacSha256(conteudo, segredo) {
    return node_crypto_1.default.createHmac('sha256', segredo).update(conteudo).digest('hex');
}
/** Comparação em tempo constante (evita timing attack na verificação de assinatura). */
function iguaisEmTempoConstante(a, b) {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && node_crypto_1.default.timingSafeEqual(ba, bb);
}
//# sourceMappingURL=tokens.js.map