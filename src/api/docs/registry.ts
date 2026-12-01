import { extendZodWithOpenApi, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

// Habilita .openapi() nos schemas Zod. Os MESMOS schemas validam as requisições e
// geram o documento OpenAPI — a documentação nunca diverge do contrato real.
extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

export const bearerAuth = registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
  description: 'Access token obtido em POST /auth/login. Envie como: Authorization: Bearer <token>',
});

export { z };
