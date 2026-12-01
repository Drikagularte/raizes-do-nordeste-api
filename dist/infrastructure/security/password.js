"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.obterHashFicticio = exports.compararSenha = exports.hashSenha = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const env_1 = require("../../config/env");
/** Hash de senha com bcrypt (salt aleatório embutido). A senha em texto puro nunca é persistida. */
const hashSenha = (senha) => bcryptjs_1.default.hash(senha, env_1.env.BCRYPT_ROUNDS);
exports.hashSenha = hashSenha;
const compararSenha = (senha, hash) => bcryptjs_1.default.compare(senha, hash);
exports.compararSenha = compararSenha;
let hashFicticio;
/**
 * Hash usado quando o e-mail não existe no login: fazemos a comparação mesmo assim,
 * para que o tempo de resposta seja parecido com o de um e-mail existente
 * (mitiga enumeração de usuários por diferença de tempo).
 */
const obterHashFicticio = () => (hashFicticio ??= bcryptjs_1.default.hashSync('senha-ficticia-anti-enumeracao', env_1.env.BCRYPT_ROUNDS));
exports.obterHashFicticio = obterHashFicticio;
//# sourceMappingURL=password.js.map