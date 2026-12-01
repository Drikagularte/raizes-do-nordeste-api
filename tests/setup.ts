import { afterAll } from 'vitest';
import { prisma } from '../src/infrastructure/database/prisma';

// Cada arquivo de teste usa sua própria instância do Prisma Client (módulos isolados):
// fecha a conexão ao final para não deixar o arquivo SQLite preso.
afterAll(async () => {
  await prisma.$disconnect();
});
