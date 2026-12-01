import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TEST_ENV } from '../vitest.config';

/**
 * Executado uma única vez antes da suíte: recria prisma/test.db do zero,
 * aplica as migrations e carrega o seed (cenário com IDs previsíveis).
 */
export default function setup() {
  const raiz = path.resolve(__dirname, '..');
  for (const arquivo of ['test.db', 'test.db-journal']) {
    fs.rmSync(path.join(raiz, 'prisma', arquivo), { force: true });
  }
  Object.assign(process.env, TEST_ENV);
  const ambiente: NodeJS.ProcessEnv = { ...process.env, ...TEST_ENV };
  delete ambiente.RUST_LOG;
  const opcoes = { cwd: raiz, env: ambiente, stdio: 'pipe' as const };
  execSync('npx prisma migrate deploy', opcoes);
  execSync('npx tsx prisma/seed.ts', opcoes);
}
