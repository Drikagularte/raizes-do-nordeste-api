"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.usuariosRouter = exports.authRouter = void 0;
const express_1 = require("express");
const auth_service_1 = require("../../application/services/auth.service");
const usuario_service_1 = require("../../application/services/usuario.service");
const enums_1 = require("../../domain/shared/enums");
const registry_1 = require("../docs/registry");
const contexto_1 = require("../http/contexto");
const route_1 = require("../http/route");
const rate_limit_1 = require("../middlewares/rate-limit");
const common_1 = require("../schemas/common");
const dtos_1 = require("../schemas/dtos");
exports.authRouter = (0, express_1.Router)();
exports.usuariosRouter = (0, express_1.Router)();
const Nome = registry_1.z.string().trim().min(2, 'Mínimo de 2 caracteres').max(100);
const Telefone = registry_1.z.string().trim().regex(/^\+?\d{10,13}$/, 'Telefone deve ter de 10 a 13 dígitos (somente números)');
const TokensSchema = registry_1.z.object({
    accessToken: registry_1.z.string().openapi({ example: 'eyJhbGciOiJIUzI1NiIs...' }),
    tokenType: registry_1.z.literal('Bearer'),
    expiresIn: registry_1.z.number().int().openapi({ example: 3600 }),
    refreshToken: registry_1.z.string().openapi({ example: 'u2Fh...base64url' }),
});
// ------------------------------------------------------------------ /auth
(0, route_1.definirRota)(exports.authRouter, {
    method: 'post',
    path: '/auth/registro',
    tag: 'Auth',
    summary: 'Cadastrar cliente',
    description: 'Cria uma conta de CLIENTE. Os consentimentos (fidelidade e marketing) são opcionais e registrados com versão do termo, data e IP (LGPD).',
    auth: 'publico',
    extraMiddlewares: [rate_limit_1.limiteAuth],
    body: registry_1.z.object({
        nome: Nome,
        email: common_1.Email,
        senha: common_1.Senha,
        telefone: Telefone.optional(),
        consentimentoFidelidade: registry_1.z.boolean().optional().openapi({ description: 'Aceite do programa de fidelidade (necessário para acumular/resgatar pontos)' }),
        consentimentoMarketing: registry_1.z.boolean().optional(),
    }),
    bodyExample: { nome: 'Maria Clara', email: 'maria@email.com', senha: 'Senha@123', telefone: '81999990000', consentimentoFidelidade: true, consentimentoMarketing: false },
    success: { status: 201, description: 'Cliente cadastrado', schema: dtos_1.UsuarioSchema },
    errors: [409, 429],
    handler: (req) => auth_service_1.authService.registrar(req.validated.body, (0, contexto_1.ctxAnonimo)(req)),
});
(0, route_1.definirRota)(exports.authRouter, {
    method: 'post',
    path: '/auth/login',
    tag: 'Auth',
    summary: 'Autenticar e obter tokens',
    description: 'Retorna access token JWT (Bearer, 1h) e refresh token. Falhas são registradas na auditoria (LOGIN_FALHA) com e-mail mascarado.',
    auth: 'publico',
    extraMiddlewares: [rate_limit_1.limiteAuth],
    body: registry_1.z.object({ email: common_1.Email, senha: registry_1.z.string().min(1, 'Obrigatório') }),
    bodyExample: { email: 'cliente@raizes.com', senha: 'Senha@123' },
    success: {
        status: 200,
        description: 'Autenticado',
        schema: TokensSchema.extend({ usuario: registry_1.z.object({ id: registry_1.z.number().int(), nome: registry_1.z.string(), perfil: dtos_1.PerfilEnum, unidadeId: registry_1.z.number().int().nullable() }) }),
        example: { accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', tokenType: 'Bearer', expiresIn: 3600, refreshToken: 'Q2xpZW50ZS1yZWZyZXNo...', usuario: { id: 6, nome: 'Maria Cliente', perfil: 'CLIENTE', unidadeId: null } },
    },
    errors: [401, 429],
    handler: (req) => auth_service_1.authService.login(req.validated.body.email, req.validated.body.senha, (0, contexto_1.ctxAnonimo)(req)),
});
(0, route_1.definirRota)(exports.authRouter, {
    method: 'post',
    path: '/auth/refresh',
    tag: 'Auth',
    summary: 'Renovar tokens (rotação de refresh token)',
    description: 'O refresh token usado é revogado e um novo par é emitido. Reuso de um token revogado encerra todas as sessões do usuário.',
    auth: 'publico',
    extraMiddlewares: [rate_limit_1.limiteAuth],
    body: registry_1.z.object({ refreshToken: registry_1.z.string().min(20) }),
    success: { status: 200, description: 'Novos tokens', schema: TokensSchema },
    errors: [401],
    handler: (req) => auth_service_1.authService.refresh(req.validated.body.refreshToken),
});
(0, route_1.definirRota)(exports.authRouter, {
    method: 'post',
    path: '/auth/logout',
    tag: 'Auth',
    summary: 'Encerrar sessão (revoga o refresh token)',
    auth: [],
    body: registry_1.z.object({ refreshToken: registry_1.z.string().min(20) }),
    success: { status: 204, description: 'Sessão encerrada' },
    handler: async (req) => {
        await auth_service_1.authService.logout(req.validated.body.refreshToken, req.usuario.id);
    },
});
// ------------------------------------------------------------------ /usuarios (titular)
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'get',
    path: '/usuarios/me',
    tag: 'Usuários',
    summary: 'Consultar o próprio perfil',
    auth: [],
    success: { status: 200, description: 'Perfil do usuário autenticado', schema: dtos_1.UsuarioSchema },
    handler: (req) => usuario_service_1.usuarioService.me(req.usuario.id),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'patch',
    path: '/usuarios/me',
    tag: 'Usuários',
    summary: 'Atualizar o próprio perfil (correção de dados - LGPD art. 18, III)',
    description: 'Para trocar a senha informe senhaAtual e novaSenha; a troca encerra as sessões abertas.',
    auth: [],
    body: registry_1.z
        .object({ nome: Nome.optional(), telefone: Telefone.nullable().optional(), senhaAtual: registry_1.z.string().optional(), novaSenha: common_1.Senha.optional() })
        .refine((b) => Object.keys(b).length > 0, { message: 'Informe ao menos um campo.' }),
    success: { status: 200, description: 'Perfil atualizado', schema: dtos_1.UsuarioSchema },
    handler: (req) => usuario_service_1.usuarioService.atualizarMe(req.usuario.id, req.validated.body, (0, contexto_1.ctx)(req)),
});
const ConsentimentosSchema = registry_1.z.object({
    fidelidade: registry_1.z.object({ concedido: registry_1.z.boolean(), versaoTermo: registry_1.z.string(), atualizadoEm: registry_1.z.string().nullable().or(registry_1.z.date()) }),
    marketing: registry_1.z.object({ concedido: registry_1.z.boolean(), versaoTermo: registry_1.z.string(), atualizadoEm: registry_1.z.string().nullable().or(registry_1.z.date()) }),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'get',
    path: '/usuarios/me/consentimentos',
    tag: 'Usuários',
    summary: 'Consultar consentimentos vigentes',
    auth: [],
    success: { status: 200, description: 'Situação atual dos consentimentos', schema: ConsentimentosSchema },
    handler: (req) => usuario_service_1.usuarioService.consentimentos(req.usuario.id),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'put',
    path: '/usuarios/me/consentimentos',
    tag: 'Usuários',
    summary: 'Conceder ou revogar consentimentos (LGPD art. 8º, §5º)',
    description: 'Cada alteração gera um novo registro histórico (tabela consentimentos) com versão do termo, data e IP.',
    auth: [],
    body: registry_1.z
        .object({ fidelidade: registry_1.z.boolean().optional(), marketing: registry_1.z.boolean().optional() })
        .refine((b) => b.fidelidade !== undefined || b.marketing !== undefined, { message: 'Informe fidelidade e/ou marketing.' }),
    bodyExample: { fidelidade: true, marketing: false },
    success: { status: 200, description: 'Consentimentos atualizados', schema: ConsentimentosSchema },
    handler: (req) => usuario_service_1.usuarioService.atualizarConsentimentos(req.usuario.id, req.validated.body, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'get',
    path: '/usuarios/me/dados',
    tag: 'Usuários',
    summary: 'Exportar meus dados pessoais (acesso/portabilidade - LGPD art. 18, II e V)',
    auth: [],
    success: { status: 200, description: 'Relatório com dados do titular, consentimentos, pedidos e fidelidade', schema: registry_1.z.record(registry_1.z.unknown()) },
    handler: (req) => usuario_service_1.usuarioService.exportarDados(req.usuario.id, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'delete',
    path: '/usuarios/me',
    tag: 'Usuários',
    summary: 'Excluir minha conta (anonimização - LGPD art. 18, IV e VI)',
    description: 'Substitui nome/e-mail/telefone por valores anônimos, revoga sessões e consentimentos. Pedidos são mantidos sem identificação (obrigação fiscal).',
    auth: [],
    success: { status: 204, description: 'Conta anonimizada' },
    errors: [409],
    handler: async (req) => {
        await usuario_service_1.usuarioService.anonimizar(req.usuario.id, (0, contexto_1.ctx)(req));
    },
});
// ------------------------------------------------------------------ /usuarios (gestão)
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'get',
    path: '/usuarios',
    tag: 'Usuários',
    summary: 'Listar usuários (dados mascarados)',
    description: 'Minimização: e-mail e telefone retornam mascarados na listagem.',
    auth: ['ADMIN'],
    query: common_1.PaginacaoQuery.extend({ perfil: dtos_1.PerfilEnum.optional() }),
    success: { status: 200, description: 'Página de usuários', schema: (0, common_1.pagina)(dtos_1.UsuarioSchema.omit({ saldoPontos: true, consentimentoFidelidade: true })) },
    handler: (req) => usuario_service_1.usuarioService.listar(req.validated.query),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'get',
    path: '/usuarios/{id}',
    tag: 'Usuários',
    summary: 'Consultar dados completos de um usuário (acesso auditado)',
    description: 'Restrito ao administrador (minimização - LGPD). Todo acesso gera registro DADOS_PESSOAIS_ACESSADOS na auditoria.',
    auth: ['ADMIN'],
    params: common_1.IdParam,
    success: { status: 200, description: 'Usuário', schema: dtos_1.UsuarioSchema },
    errors: [404],
    handler: (req) => usuario_service_1.usuarioService.obterPorId(req.validated.params.id, (0, contexto_1.ctx)(req)),
});
(0, route_1.definirRota)(exports.usuariosRouter, {
    method: 'post',
    path: '/usuarios',
    tag: 'Usuários',
    summary: 'Cadastrar funcionário (gerente, atendente, cozinha ou admin)',
    auth: ['ADMIN'],
    body: registry_1.z.object({ nome: Nome, email: common_1.Email, senha: common_1.Senha, telefone: Telefone.optional(), perfil: registry_1.z.enum(enums_1.PERFIS), unidadeId: registry_1.z.number().int().positive().nullable().optional() }),
    bodyExample: { nome: 'João Atendente', email: 'joao@raizes.com', senha: 'Senha@123', perfil: 'ATENDENTE', unidadeId: 1 },
    success: { status: 201, description: 'Funcionário criado', schema: dtos_1.UsuarioSchema },
    errors: [404, 409],
    handler: (req) => usuario_service_1.usuarioService.criarFuncionario(req.validated.body, (0, contexto_1.ctx)(req)),
});
//# sourceMappingURL=auth-usuarios.routes.js.map