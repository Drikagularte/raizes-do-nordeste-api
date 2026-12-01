"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Prisma = exports.prisma = void 0;
const client_1 = require("@prisma/client");
Object.defineProperty(exports, "Prisma", { enumerable: true, get: function () { return client_1.Prisma; } });
/** Instância única do Prisma Client (pool de conexões compartilhado). */
exports.prisma = new client_1.PrismaClient();
//# sourceMappingURL=prisma.js.map