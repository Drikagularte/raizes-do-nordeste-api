import crypto from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { expect } from 'vitest';
import { criarApp } from '../src/app';

/** Usuários do seed (senha única: Senha@123). IDs previsíveis definidos em prisma/seed.ts. */
export const SENHA = 'Senha@123';
export const USUARIOS = {
  admin: { id: 1, email: 'admin@raizes.com' },
  gerenteRecife: { id: 2, email: 'gerente.recife@raizes.com' },
  atendenteRecife: { id: 3, email: 'atendente.recife@raizes.com' },
  cozinhaRecife: { id: 4, email: 'cozinha.recife@raizes.com' },
  gerenteFortaleza: { id: 5, email: 'gerente.fortaleza@raizes.com' },
  cliente: { id: 6, email: 'cliente@raizes.com' },
  clienteSemConsentimento: { id: 7, email: 'cliente.semconsentimento@raizes.com' },
} as const;
export type ChaveUsuario = keyof typeof USUARIOS;

/** Unidades/produtos do seed. */
export const RECIFE = 1;
export const FORTALEZA = 2;
export const NATAL_INATIVA = 4;
export const PRODUTO = {
  tapiocaCarne: 1, // R$ 24,90
  baiaoDeDois: 4, // R$ 34,90
  acaraje: 5, // R$ 22,00 (Recife tem só 2)
  sucoCaja: 6, // R$ 9,90
  caldoDeCana: 7, // R$ 8,50
} as const;

let appSingleton: Express | undefined;
export function app(): Express {
  appSingleton ??= criarApp();
  return appSingleton;
}

export interface Sessao {
  accessToken: string;
  refreshToken: string;
  usuario: { id: number; perfil: string; unidadeId: number | null };
}

/** Faz login por e-mail e devolve os tokens (falha o teste se o login não for 200). */
export async function login(email: string, senha = SENHA, aplicacao: Express = app()): Promise<Sessao> {
  const res = await request(aplicacao).post('/auth/login').send({ email, senha });
  expect(res.status, `login de ${email}: ${JSON.stringify(res.body)}`).toBe(200);
  return res.body as Sessao;
}

const cacheTokens = new Map<string, string>();
/** Access token (em cache por arquivo de teste) de um usuário do seed. */
export async function token(quem: ChaveUsuario): Promise<string> {
  const email = USUARIOS[quem].email;
  let t = cacheTokens.get(email);
  if (!t) {
    t = (await login(email)).accessToken;
    cacheTokens.set(email, t);
  }
  return t;
}

type Metodo = 'get' | 'post' | 'put' | 'patch' | 'delete';
/** Requisição autenticada: `(await como('cliente')).post('/pedidos').send(...)`. */
export async function como(quem: ChaveUsuario | { token: string }) {
  const bearer = typeof quem === 'string' ? await token(quem) : quem.token;
  const comToken = (metodo: Metodo) => (url: string) => request(app())[metodo](url).set('Authorization', `Bearer ${bearer}`);
  return { get: comToken('get'), post: comToken('post'), put: comToken('put'), patch: comToken('patch'), delete: comToken('delete') };
}

export interface ItemPedido {
  produtoId: number;
  quantidade: number;
}

/** Cria um pedido e exige 201. */
export async function criarPedido(quem: ChaveUsuario, body: Record<string, unknown>) {
  const res = await (await como(quem)).post('/pedidos').send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: number; status: string; total: number; subtotal: number; desconto: number; pontosResgatados: number; pontosGerados: number };
}

/** Saldo atual de um produto numa unidade (consultado como ADMIN). */
export async function saldoEstoque(unidadeId: number, produtoId: number): Promise<number> {
  const res = await (await como('admin')).get(`/estoque?unidadeId=${unidadeId}&limit=100`);
  expect(res.status).toBe(200);
  const linha = (res.body.data as { produtoId: number; quantidade: number }[]).find((e) => e.produtoId === produtoId);
  if (!linha) throw new Error(`Produto ${produtoId} sem estoque na unidade ${unidadeId}`);
  return linha.quantidade;
}

/** Saldo de pontos do cliente autenticado. */
export async function saldoPontos(quem: ChaveUsuario = 'cliente'): Promise<number> {
  const res = await (await como(quem)).get('/fidelidade/saldo');
  expect(res.status).toBe(200);
  return res.body.saldoPontos as number;
}

/** Valida o formato padronizado de erro da API. */
export function esperarErro(res: request.Response, status: number, codigo?: string) {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  expect(Object.keys(res.body).sort()).toEqual(['details', 'error', 'message', 'path', 'requestId', 'timestamp']);
  expect(typeof res.body.message).toBe('string');
  expect(Array.isArray(res.body.details)).toBe(true);
  expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  expect(res.body.requestId).toBe(res.headers['x-request-id']);
  if (codigo) expect(res.body.error).toBe(codigo);
}

export const novaChave = () => crypto.randomUUID();
export const emailUnico = (prefixo = 'teste') => `${prefixo}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}@exemplo.com`;
