"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.definirRota = definirRota;
const errors_1 = require("../../domain/shared/errors");
const registry_1 = require("../docs/registry");
const auth_1 = require("../middlewares/auth");
const common_1 = require("../schemas/common");
const DESCRICAO_STATUS = {
    400: 'Requisição malformada (ex.: JSON inválido)',
    401: 'Não autenticado (token ausente, inválido ou expirado)',
    403: 'Perfil sem permissão para a operação',
    404: 'Recurso não encontrado',
    409: 'Conflito com regra de negócio',
    422: 'Erro de validação dos dados enviados',
    413: 'Corpo da requisição acima do tamanho máximo (100 KB)',
    415: 'Codificação do corpo não suportada (use JSON UTF-8)',
    429: 'Muitas requisições (limite por IP)',
    502: 'Falha no serviço externo de pagamento',
};
function caminhoDoCampo(path) {
    return path.reduce((acc, p) => (typeof p === 'number' ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), '');
}
function validar(schema, valor, origem) {
    if (!schema)
        return valor;
    const r = schema.safeParse(valor ?? {});
    if (!r.success) {
        throw new errors_1.ValidationError('Um ou mais campos são inválidos.', r.error.issues.map((i) => ({ field: caminhoDoCampo(i.path) || origem, issue: i.message })));
    }
    return r.data;
}
function definirRota(router, def) {
    const publico = def.auth === 'publico';
    const perfisPermitidos = def.auth === 'publico' ? [] : def.auth;
    const erros = new Set(def.errors ?? []);
    if (def.params || def.query || def.body || def.headers)
        erros.add(422);
    if (def.body) {
        erros.add(400);
        erros.add(413);
        erros.add(415);
    }
    erros.add(429);
    if (!publico)
        erros.add(401);
    if (!publico && perfisPermitidos.length > 0)
        erros.add(403);
    // ---------- documentação OpenAPI
    const perfis = publico ? 'Público (sem token)' : perfisPermitidos.length ? `JWT | Perfis: ${perfisPermitidos.join(', ')}` : 'JWT | Qualquer perfil autenticado';
    registry_1.registry.registerPath({
        method: def.method,
        path: def.path,
        tags: [def.tag],
        summary: def.summary,
        description: `${def.description ? `${def.description}\n\n` : ''}**Autenticação/permissão:** ${perfis}`,
        security: publico ? [] : [{ bearerAuth: [] }],
        request: {
            ...(def.params ? { params: def.params } : {}),
            ...(def.query ? { query: def.query } : {}),
            ...(def.headers ? { headers: def.headers } : {}),
            ...(def.body
                ? { body: { required: true, content: { 'application/json': { schema: def.body, ...(def.bodyExample ? { example: def.bodyExample } : {}) } } } }
                : {}),
        },
        responses: {
            [def.success.status]: {
                description: def.success.description,
                ...(def.success.schema
                    ? { content: { 'application/json': { schema: def.success.schema, ...(def.success.example ? { example: def.success.example } : {}) } } }
                    : {}),
            },
            ...Object.fromEntries((def.alternatives ?? []).map((alt) => [
                alt.status,
                { description: alt.description, ...(alt.schema ? { content: { 'application/json': { schema: alt.schema } } } : {}) },
            ])),
            ...Object.fromEntries([...erros].sort().map((s) => [s, { description: DESCRICAO_STATUS[s] ?? 'Erro', content: { 'application/json': { schema: common_1.ErroSchema } } }])),
        },
    });
    // ---------- rota Express
    const expressPath = def.path.replace(/\{(\w+)\}/g, ':$1');
    const middlewares = [];
    if (!publico) {
        middlewares.push(auth_1.autenticar);
        if (perfisPermitidos.length)
            middlewares.push((0, auth_1.autorizar)(...perfisPermitidos));
    }
    middlewares.push(...(def.extraMiddlewares ?? []));
    middlewares.push(async (req, res, next) => {
        try {
            const vreq = req;
            vreq.validated = {
                params: validar(def.params, req.params, 'params'),
                query: validar(def.query, req.query, 'query'),
                body: validar(def.body, req.body, 'body'),
                headers: validar(def.headers, req.headers, 'headers'),
            };
            const resultado = await def.handler(vreq, res);
            if (res.headersSent)
                return;
            if (def.success.status === 204 || resultado === undefined)
                res.status(def.success.status).end();
            else
                res.status(def.success.status).json(resultado);
        }
        catch (err) {
            next(err);
        }
    });
    router[def.method](expressPath, ...middlewares);
}
//# sourceMappingURL=route.js.map