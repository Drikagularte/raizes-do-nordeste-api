import { defineConfig } from 'vitest/config';

/**
 * Configuração da suíte automatizada (unitários de domínio + e2e HTTP com supertest).
 * - Banco isolado: prisma/test.db (recriado a cada execução pelo globalSetup).
 * - SQLite + seed compartilhado => arquivos executados em sequência num único processo.
 * - As variáveis abaixo chegam ao process.env do worker ANTES de qualquer import de
 *   src/config/env (o dotenv não sobrescreve variáveis já definidas).
 */
export const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'file:./test.db',
  JWT_SECRET: 'segredo-jwt-exclusivo-da-suite-de-testes-0123456789',
  JWT_EXPIRES_IN: '3600',
  REFRESH_TOKEN_DAYS: '7',
  BCRYPT_ROUNDS: '4',
  PAYMENT_WEBHOOK_SECRET: 'segredo-webhook-testes',
  PAYMENT_TIMEOUT_MS: '2000',
  PAYMENT_MAX_RETRIES: '2',
  AUDIT_RETENTION_DAYS: '365',
  LOG_LEVEL: 'silent',
};

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/setup.ts'],
    env: TEST_ENV,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 20000,
    hookTimeout: 60000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/server.ts'],
      reporter: ['text', 'text-summary', 'html'],
      reportsDirectory: './coverage',
    },
  },
});
