import { Prisma, PrismaClient } from '@prisma/client';

/** Instância única do Prisma Client (pool de conexões compartilhado). */
export const prisma = new PrismaClient();

/** Cliente aceito pelos serviços: o client raiz ou um client de transação. */
export type Db = PrismaClient | Prisma.TransactionClient;

export { Prisma };
