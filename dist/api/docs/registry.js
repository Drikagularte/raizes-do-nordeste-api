"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.z = exports.bearerAuth = exports.registry = void 0;
const zod_to_openapi_1 = require("@asteasolutions/zod-to-openapi");
const zod_1 = require("zod");
Object.defineProperty(exports, "z", { enumerable: true, get: function () { return zod_1.z; } });
// Habilita .openapi() nos schemas Zod. Os MESMOS schemas validam as requisições e
// geram o documento OpenAPI — a documentação nunca diverge do contrato real.
(0, zod_to_openapi_1.extendZodWithOpenApi)(zod_1.z);
exports.registry = new zod_to_openapi_1.OpenAPIRegistry();
exports.bearerAuth = exports.registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Access token obtido em POST /auth/login. Envie como: Authorization: Bearer <token>',
});
//# sourceMappingURL=registry.js.map