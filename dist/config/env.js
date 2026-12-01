"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isTest = exports.env = void 0;
require("dotenv/config");
const zod_1 = require("zod");
/**
 * Configuração tipada e validada na inicialização. Se alguma variável obrigatória
 * estiver ausente ou inválida a API não sobe (fail fast), evitando rodar com
 * segredos padrão em produção.
 */
const schema = zod_1.z.object({
    NODE_ENV: zod_1.z.enum(['development', 'test', 'production']).default('development'),
    PORT: zod_1.z.coerce.number().int().positive().default(3000),
    DATABASE_URL: zod_1.z.string().min(1),
    JWT_SECRET: zod_1.z.string().min(32, 'JWT_SECRET deve ter pelo menos 32 caracteres'),
    JWT_EXPIRES_IN: zod_1.z.coerce.number().int().positive().default(3600),
    REFRESH_TOKEN_DAYS: zod_1.z.coerce.number().int().positive().default(7),
    BCRYPT_ROUNDS: zod_1.z.coerce.number().int().min(4).max(15).default(10),
    PAYMENT_WEBHOOK_SECRET: zod_1.z.string().min(8),
    PAYMENT_TIMEOUT_MS: zod_1.z.coerce.number().int().positive().default(2000),
    PAYMENT_MAX_RETRIES: zod_1.z.coerce.number().int().min(0).max(5).default(2),
    PEDIDO_EXPIRACAO_MINUTOS: zod_1.z.coerce.number().int().positive().default(30),
    PAGAMENTO_PENDENTE_EXPIRACAO_MINUTOS: zod_1.z.coerce.number().int().positive().default(30),
    AUDIT_RETENTION_DAYS: zod_1.z.coerce.number().int().positive().default(365),
    LOG_LEVEL: zod_1.z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
    // eslint-disable-next-line no-console
    console.error('Variáveis de ambiente inválidas:', parsed.error.flatten().fieldErrors);
    throw new Error('Configuração inválida. Verifique o arquivo .env (veja .env.example).');
}
exports.env = parsed.data;
exports.isTest = exports.env.NODE_ENV === 'test';
//# sourceMappingURL=env.js.map