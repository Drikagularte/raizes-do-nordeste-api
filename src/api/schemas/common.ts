import { registry, z } from '../docs/registry';

/** Padrão ÚNICO de erro retornado por todas as falhas da API. */
export const ErroSchema = registry.register(
  'Erro',
  z
    .object({
      error: z.string().openapi({ example: 'ESTOQUE_INSUFICIENTE' }),
      message: z.string().openapi({ example: 'Não há quantidade suficiente para um ou mais itens.' }),
      details: z.array(z.object({ field: z.string(), issue: z.string() })).openapi({ example: [{ field: 'itens[0].quantidade', issue: 'Disponível: 1' }] }),
      timestamp: z.string().openapi({ example: '2026-02-05T12:00:00.000Z' }),
      path: z.string().openapi({ example: '/pedidos' }),
      requestId: z.string().openapi({ example: '8f14e45f-ceea-467f-a8f4-3b1b2a6c9d10' }),
    })
    .openapi({ description: 'Formato padronizado de erro' }),
);

export const PaginacaoQuery = z.object({
  page: z.coerce.number().int().min(1).default(1).openapi({ example: 1, description: 'Página (inicia em 1)' }),
  limit: z.coerce.number().int().min(1).max(100).default(10).openapi({ example: 10, description: 'Itens por página (máx. 100)' }),
});

export const MetaSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  total: z.number().int(),
  totalPages: z.number().int(),
});

export const pagina = <T extends z.ZodTypeAny>(item: T) => z.object({ data: z.array(item), meta: MetaSchema });

export const IdParam = z.object({
  id: z.coerce.number().int().positive().openapi({ param: { name: 'id', in: 'path' }, example: 1 }),
});

/** Booleano vindo de query string ("true"/"false"). */
export const boolQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional();

export const IdempotencyHeader = z.object({
  'idempotency-key': z
    .string()
    .min(8)
    .max(100)
    .optional()
    .openapi({ description: 'Chave única gerada pelo cliente (ex.: UUID). Reenviar a mesma chave não duplica a operação.', example: 'b7f6c2e0-6a1d-4c39-9f1e-1d2a3b4c5d6e' }),
});

export const Senha = z
  .string()
  .min(8, 'Mínimo de 8 caracteres')
  .max(72, 'Máximo de 72 caracteres')
  .regex(/[A-Za-z]/, 'Deve conter ao menos uma letra')
  .regex(/\d/, 'Deve conter ao menos um número');

export const Email = z.string().trim().email('E-mail inválido').max(120);
