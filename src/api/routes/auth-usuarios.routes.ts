import { Router } from 'express';
import { authService } from '../../application/services/auth.service';
import { usuarioService } from '../../application/services/usuario.service';
import { PERFIS } from '../../domain/shared/enums';
import { z } from '../docs/registry';
import { ctx, ctxAnonimo } from '../http/contexto';
import { definirRota } from '../http/route';
import { limiteAuth } from '../middlewares/rate-limit';
import { Email, IdParam, PaginacaoQuery, pagina, Senha } from '../schemas/common';
import { PerfilEnum, UsuarioSchema } from '../schemas/dtos';

export const authRouter = Router();
export const usuariosRouter = Router();

const Nome = z.string().trim().min(2, 'Mínimo de 2 caracteres').max(100);
const Telefone = z.string().trim().regex(/^\+?\d{10,13}$/, 'Telefone deve ter de 10 a 13 dígitos (somente números)');

const TokensSchema = z.object({
  accessToken: z.string().openapi({ example: 'eyJhbGciOiJIUzI1NiIs...' }),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().openapi({ example: 3600 }),
  refreshToken: z.string().openapi({ example: 'u2Fh...base64url' }),
});

// Rotas de autenticação.

definirRota(authRouter, {
  method: 'post',
  path: '/auth/registro',
  tag: 'Auth',
  summary: 'Cadastrar cliente',
  description: 'Cria uma conta de CLIENTE. Os consentimentos (fidelidade e marketing) são opcionais e registrados com versão do termo, data e IP (LGPD).',
  auth: 'publico',
  extraMiddlewares: [limiteAuth],
  body: z.object({
    nome: Nome,
    email: Email,
    senha: Senha,
    telefone: Telefone.optional(),
    consentimentoFidelidade: z.boolean().optional().openapi({ description: 'Aceite do programa de fidelidade (necessário para acumular/resgatar pontos)' }),
    consentimentoMarketing: z.boolean().optional(),
  }),
  bodyExample: { nome: 'Maria Clara', email: 'maria@email.com', senha: 'Senha@123', telefone: '81999990000', consentimentoFidelidade: true, consentimentoMarketing: false },
  success: { status: 201, description: 'Cliente cadastrado', schema: UsuarioSchema },
  errors: [409, 429],
  handler: (req) => authService.registrar(req.validated.body, ctxAnonimo(req)),
});

definirRota(authRouter, {
  method: 'post',
  path: '/auth/login',
  tag: 'Auth',
  summary: 'Autenticar e obter tokens',
  description: 'Retorna access token JWT (Bearer, 1h) e refresh token. Falhas são registradas na auditoria (LOGIN_FALHA) com e-mail mascarado.',
  auth: 'publico',
  extraMiddlewares: [limiteAuth],
  body: z.object({ email: Email, senha: z.string().min(1, 'Obrigatório') }),
  bodyExample: { email: 'cliente@raizes.com', senha: 'Senha@123' },
  success: {
    status: 200,
    description: 'Autenticado',
    schema: TokensSchema.extend({ usuario: z.object({ id: z.number().int(), nome: z.string(), perfil: PerfilEnum, unidadeId: z.number().int().nullable() }) }),
    example: { accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...', tokenType: 'Bearer', expiresIn: 3600, refreshToken: 'Q2xpZW50ZS1yZWZyZXNo...', usuario: { id: 6, nome: 'Maria Cliente', perfil: 'CLIENTE', unidadeId: null } },
  },
  errors: [401, 429],
  handler: (req) => authService.login(req.validated.body.email, req.validated.body.senha, ctxAnonimo(req)),
});

definirRota(authRouter, {
  method: 'post',
  path: '/auth/refresh',
  tag: 'Auth',
  summary: 'Renovar tokens (rotação de refresh token)',
  description: 'O refresh token usado é revogado e um novo par é emitido. Reuso de um token revogado encerra todas as sessões do usuário.',
  auth: 'publico',
  extraMiddlewares: [limiteAuth],
  body: z.object({ refreshToken: z.string().min(20) }),
  success: { status: 200, description: 'Novos tokens', schema: TokensSchema },
  errors: [401],
  handler: (req) => authService.refresh(req.validated.body.refreshToken),
});

definirRota(authRouter, {
  method: 'post',
  path: '/auth/logout',
  tag: 'Auth',
  summary: 'Encerrar sessão (revoga o refresh token)',
  auth: [],
  body: z.object({ refreshToken: z.string().min(20) }),
  success: { status: 204, description: 'Sessão encerrada' },
  handler: async (req) => {
    await authService.logout(req.validated.body.refreshToken, req.usuario!.id);
  },
});

// Rotas do próprio usuário.

definirRota(usuariosRouter, {
  method: 'get',
  path: '/usuarios/me',
  tag: 'Usuários',
  summary: 'Consultar o próprio perfil',
  auth: [],
  success: { status: 200, description: 'Perfil do usuário autenticado', schema: UsuarioSchema },
  handler: (req) => usuarioService.me(req.usuario!.id),
});

definirRota(usuariosRouter, {
  method: 'patch',
  path: '/usuarios/me',
  tag: 'Usuários',
  summary: 'Atualizar o próprio perfil (correção de dados - LGPD art. 18, III)',
  description: 'Para trocar a senha informe senhaAtual e novaSenha; a troca encerra as sessões abertas.',
  auth: [],
  body: z
    .object({ nome: Nome.optional(), telefone: Telefone.nullable().optional(), senhaAtual: z.string().optional(), novaSenha: Senha.optional() })
    .refine((b) => Object.keys(b).length > 0, { message: 'Informe ao menos um campo.' }),
  success: { status: 200, description: 'Perfil atualizado', schema: UsuarioSchema },
  handler: (req) => usuarioService.atualizarMe(req.usuario!.id, req.validated.body, ctx(req)),
});

const ConsentimentosSchema = z.object({
  fidelidade: z.object({ concedido: z.boolean(), versaoTermo: z.string(), atualizadoEm: z.string().nullable().or(z.date()) }),
  marketing: z.object({ concedido: z.boolean(), versaoTermo: z.string(), atualizadoEm: z.string().nullable().or(z.date()) }),
});

definirRota(usuariosRouter, {
  method: 'get',
  path: '/usuarios/me/consentimentos',
  tag: 'Usuários',
  summary: 'Consultar consentimentos vigentes',
  auth: [],
  success: { status: 200, description: 'Situação atual dos consentimentos', schema: ConsentimentosSchema },
  handler: (req) => usuarioService.consentimentos(req.usuario!.id),
});

definirRota(usuariosRouter, {
  method: 'put',
  path: '/usuarios/me/consentimentos',
  tag: 'Usuários',
  summary: 'Conceder ou revogar consentimentos (LGPD art. 8º, §5º)',
  description: 'Cada alteração gera um novo registro histórico (tabela consentimentos) com versão do termo, data e IP.',
  auth: [],
  body: z
    .object({ fidelidade: z.boolean().optional(), marketing: z.boolean().optional() })
    .refine((b) => b.fidelidade !== undefined || b.marketing !== undefined, { message: 'Informe fidelidade e/ou marketing.' }),
  bodyExample: { fidelidade: true, marketing: false },
  success: { status: 200, description: 'Consentimentos atualizados', schema: ConsentimentosSchema },
  handler: (req) => usuarioService.atualizarConsentimentos(req.usuario!.id, req.validated.body, ctx(req)),
});

definirRota(usuariosRouter, {
  method: 'get',
  path: '/usuarios/me/dados',
  tag: 'Usuários',
  summary: 'Exportar meus dados pessoais (acesso/portabilidade - LGPD art. 18, II e V)',
  auth: [],
  success: { status: 200, description: 'Relatório com dados do titular, consentimentos, pedidos e fidelidade', schema: z.record(z.unknown()) },
  handler: (req) => usuarioService.exportarDados(req.usuario!.id, ctx(req)),
});

definirRota(usuariosRouter, {
  method: 'delete',
  path: '/usuarios/me',
  tag: 'Usuários',
  summary: 'Excluir minha conta (anonimização - LGPD art. 18, IV e VI)',
  description: 'Substitui nome/e-mail/telefone por valores anônimos, revoga sessões e consentimentos. Pedidos são mantidos sem identificação (obrigação fiscal).',
  auth: [],
  success: { status: 204, description: 'Conta anonimizada' },
  errors: [409],
  handler: async (req) => {
    await usuarioService.anonimizar(req.usuario!.id, ctx(req));
  },
});

// Rotas de gestão de usuários.

definirRota(usuariosRouter, {
  method: 'get',
  path: '/usuarios',
  tag: 'Usuários',
  summary: 'Listar usuários (dados mascarados)',
  description: 'Minimização: e-mail e telefone retornam mascarados na listagem.',
  auth: ['ADMIN'],
  query: PaginacaoQuery.extend({ perfil: PerfilEnum.optional() }),
  success: { status: 200, description: 'Página de usuários', schema: pagina(UsuarioSchema.omit({ saldoPontos: true, consentimentoFidelidade: true })) },
  handler: (req) => usuarioService.listar(req.validated.query),
});

definirRota(usuariosRouter, {
  method: 'get',
  path: '/usuarios/{id}',
  tag: 'Usuários',
  summary: 'Consultar dados completos de um usuário (acesso auditado)',
  description: 'Restrito ao administrador (minimização - LGPD). Todo acesso gera registro DADOS_PESSOAIS_ACESSADOS na auditoria.',
  auth: ['ADMIN'],
  params: IdParam,
  success: { status: 200, description: 'Usuário', schema: UsuarioSchema },
  errors: [404],
  handler: (req) => usuarioService.obterPorId(req.validated.params.id, ctx(req)),
});

definirRota(usuariosRouter, {
  method: 'post',
  path: '/usuarios',
  tag: 'Usuários',
  summary: 'Cadastrar funcionário (gerente, atendente, cozinha ou admin)',
  auth: ['ADMIN'],
  body: z.object({ nome: Nome, email: Email, senha: Senha, telefone: Telefone.optional(), perfil: z.enum(PERFIS), unidadeId: z.number().int().positive().nullable().optional() }),
  bodyExample: { nome: 'João Atendente', email: 'joao@raizes.com', senha: 'Senha@123', perfil: 'ATENDENTE', unidadeId: 1 },
  success: { status: 201, description: 'Funcionário criado', schema: UsuarioSchema },
  errors: [404, 409],
  handler: (req) => usuarioService.criarFuncionario(req.validated.body, ctx(req)),
});
