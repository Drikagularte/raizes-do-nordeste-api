"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Email = exports.Senha = exports.IdempotencyHeader = exports.boolQuery = exports.IdParam = exports.pagina = exports.MetaSchema = exports.PaginacaoQuery = exports.ErroSchema = void 0;
const registry_1 = require("../docs/registry");
/** Padrão ÚNICO de erro retornado por todas as falhas da API. */
exports.ErroSchema = registry_1.registry.register('Erro', registry_1.z
    .object({
    error: registry_1.z.string().openapi({ example: 'ESTOQUE_INSUFICIENTE' }),
    message: registry_1.z.string().openapi({ example: 'Não há quantidade suficiente para um ou mais itens.' }),
    details: registry_1.z.array(registry_1.z.object({ field: registry_1.z.string(), issue: registry_1.z.string() })).openapi({ example: [{ field: 'itens[0].quantidade', issue: 'Disponível: 1' }] }),
    timestamp: registry_1.z.string().openapi({ example: '2026-02-05T12:00:00.000Z' }),
    path: registry_1.z.string().openapi({ example: '/pedidos' }),
    requestId: registry_1.z.string().openapi({ example: '8f14e45f-ceea-467f-a8f4-3b1b2a6c9d10' }),
})
    .openapi({ description: 'Formato padronizado de erro' }));
exports.PaginacaoQuery = registry_1.z.object({
    page: registry_1.z.coerce.number().int().min(1).default(1).openapi({ example: 1, description: 'Página (inicia em 1)' }),
    limit: registry_1.z.coerce.number().int().min(1).max(100).default(10).openapi({ example: 10, description: 'Itens por página (máx. 100)' }),
});
exports.MetaSchema = registry_1.z.object({
    page: registry_1.z.number().int(),
    limit: registry_1.z.number().int(),
    total: registry_1.z.number().int(),
    totalPages: registry_1.z.number().int(),
});
const pagina = (item) => registry_1.z.object({ data: registry_1.z.array(item), meta: exports.MetaSchema });
exports.pagina = pagina;
exports.IdParam = registry_1.z.object({
    id: registry_1.z.coerce.number().int().positive().openapi({ param: { name: 'id', in: 'path' }, example: 1 }),
});
/** Booleano vindo de query string ("true"/"false"). */
exports.boolQuery = registry_1.z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional();
exports.IdempotencyHeader = registry_1.z.object({
    'idempotency-key': registry_1.z
        .string()
        .min(8)
        .max(100)
        .optional()
        .openapi({ description: 'Chave única gerada pelo cliente (ex.: UUID). Reenviar a mesma chave não duplica a operação.', example: 'b7f6c2e0-6a1d-4c39-9f1e-1d2a3b4c5d6e' }),
});
exports.Senha = registry_1.z
    .string()
    .min(8, 'Mínimo de 8 caracteres')
    .max(72, 'Máximo de 72 caracteres')
    .regex(/[A-Za-z]/, 'Deve conter ao menos uma letra')
    .regex(/\d/, 'Deve conter ao menos um número');
exports.Email = registry_1.z.string().trim().email('E-mail inválido').max(120);
//# sourceMappingURL=common.js.map