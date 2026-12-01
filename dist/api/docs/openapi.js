"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.gerarOpenApi = gerarOpenApi;
const zod_to_openapi_1 = require("@asteasolutions/zod-to-openapi");
const registry_1 = require("./registry");
/** Gera o documento OpenAPI 3.0 a partir das rotas registradas via definirRota(). */
function gerarOpenApi() {
    return new zod_to_openapi_1.OpenApiGeneratorV3(registry_1.registry.definitions).generateDocument({
        openapi: '3.0.3',
        info: {
            title: 'API Raízes do Nordeste',
            version: '1.0.0',
            description: [
                'Back-end da rede de lanchonetes **Raízes do Nordeste** (matriz + unidades), atendendo os canais APP, TOTEM, BALCAO, PICKUP e WEB.',
                '',
                '**Fluxo crítico:** `POST /auth/login` -> `GET /unidades/{id}/cardapio` -> `POST /pedidos` -> `POST /pagamentos` (mock) -> `PATCH /pedidos/{id}/status`.',
                '',
                '**Usuários de teste (seed)** — senha `Senha@123`: admin@raizes.com, gerente.recife@raizes.com, atendente.recife@raizes.com, cozinha.recife@raizes.com, cliente@raizes.com, cliente.semconsentimento@raizes.com.',
                '',
                '**Erros:** todas as falhas seguem o schema `Erro` (`error`, `message`, `details[]`, `timestamp`, `path`, `requestId`).',
                '',
                '**Paginação:** listagens aceitam `?page=1&limit=10` e retornam `{ data, meta }`.',
            ].join('\n'),
        },
        servers: [{ url: 'http://localhost:3000', description: 'Ambiente local' }],
        tags: [
            { name: 'Auth', description: 'Cadastro, login, refresh e logout' },
            { name: 'Usuários', description: 'Perfil, consentimentos e direitos do titular (LGPD); gestão de funcionários' },
            { name: 'Unidades', description: 'Unidades da rede e cardápio por unidade' },
            { name: 'Produtos', description: 'Catálogo de produtos da rede' },
            { name: 'Estoque', description: 'Saldo e movimentações por unidade' },
            { name: 'Promoções', description: 'Campanhas e cupons' },
            { name: 'Pedidos', description: 'Pedidos multicanal e ciclo de status' },
            { name: 'Pagamentos', description: 'Integração com gateway de pagamento simulado (mock)' },
            { name: 'Fidelidade', description: 'Programa de pontos Raízes+' },
            { name: 'Auditoria', description: 'Trilha de auditoria de ações sensíveis' },
            { name: 'Sistema', description: 'Saúde da aplicação' },
        ],
    });
}
//# sourceMappingURL=openapi.js.map