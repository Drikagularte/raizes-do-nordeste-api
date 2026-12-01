import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import type { ZodTypeAny } from 'zod';
import type { UsuarioAutenticado } from '../../application/contexto';
import type { Perfil } from '../../domain/shared/enums';
import { ValidationError } from '../../domain/shared/errors';
import { registry, z } from '../docs/registry';
import { autenticar, autorizar } from '../middlewares/auth';
import { ErroSchema } from '../schemas/common';

/** Registra a rota no Express e no contrato OpenAPI a partir da mesma definição. */
type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

const DESCRICAO_STATUS: Record<number, string> = {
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

export interface ValidatedRequest<P = any, Q = any, B = any, H = any> extends Request {
  usuario?: UsuarioAutenticado;
  validated: { params: P; query: Q; body: B; headers: H };
}

interface RouteDef<P extends ZodTypeAny, Q extends ZodTypeAny, B extends ZodTypeAny, H extends ZodTypeAny> {
  method: HttpMethod;
  path: string; // estilo OpenAPI: /pedidos/{id}
  tag: string;
  summary: string;
  description?: string;
  /** 'publico' ou lista de perfis autorizados (vazia = qualquer usuário autenticado). */
  auth: 'publico' | Perfil[];
  params?: P;
  query?: Q;
  body?: B;
  headers?: H;
  bodyExample?: unknown;
  success: { status: number; description: string; schema?: ZodTypeAny; example?: unknown };
  /** Respostas de sucesso alternativas (ex.: 200 em replay de Idempotency-Key). */
  alternatives?: { status: number; description: string; schema?: ZodTypeAny }[];
  errors?: number[];
  extraMiddlewares?: RequestHandler[];
  handler: (req: ValidatedRequest<z.infer<P>, z.infer<Q>, z.infer<B>, z.infer<H>>, res: Response) => Promise<unknown> | unknown;
}

function caminhoDoCampo(path: (string | number)[]): string {
  return path.reduce<string>((acc, p) => (typeof p === 'number' ? `${acc}[${p}]` : acc ? `${acc}.${p}` : p), '');
}

function validar(schema: ZodTypeAny | undefined, valor: unknown, origem: string) {
  if (!schema) return valor;
  const r = schema.safeParse(valor ?? {});
  if (!r.success) {
    throw new ValidationError(
      'Um ou mais campos são inválidos.',
      r.error.issues.map((i) => ({ field: caminhoDoCampo(i.path) || origem, issue: i.message })),
    );
  }
  return r.data;
}

export function definirRota<P extends ZodTypeAny = ZodTypeAny, Q extends ZodTypeAny = ZodTypeAny, B extends ZodTypeAny = ZodTypeAny, H extends ZodTypeAny = ZodTypeAny>(
  router: Router,
  def: RouteDef<P, Q, B, H>,
) {
  const publico = def.auth === 'publico';
  const perfisPermitidos: Perfil[] = def.auth === 'publico' ? [] : def.auth;
  const erros = new Set(def.errors ?? []);
  if (def.params || def.query || def.body || def.headers) erros.add(422);
  if (def.body) {
    erros.add(400);
    erros.add(413);
    erros.add(415);
  }
  erros.add(429);
  if (!publico) erros.add(401);
  if (!publico && perfisPermitidos.length > 0) erros.add(403);

  // ---------- documentação OpenAPI
  const perfis = publico ? 'Público (sem token)' : perfisPermitidos.length ? `JWT | Perfis: ${perfisPermitidos.join(', ')}` : 'JWT | Qualquer perfil autenticado';
  registry.registerPath({
    method: def.method,
    path: def.path,
    tags: [def.tag],
    summary: def.summary,
    description: `${def.description ? `${def.description}\n\n` : ''}**Autenticação/permissão:** ${perfis}`,
    security: publico ? [] : [{ bearerAuth: [] }],
    request: {
      ...(def.params ? { params: def.params as any } : {}),
      ...(def.query ? { query: def.query as any } : {}),
      ...(def.headers ? { headers: def.headers as any } : {}),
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
      ...Object.fromEntries(
        (def.alternatives ?? []).map((alt) => [
          alt.status,
          { description: alt.description, ...(alt.schema ? { content: { 'application/json': { schema: alt.schema } } } : {}) },
        ]),
      ),
      ...Object.fromEntries(
        [...erros].sort().map((s) => [s, { description: DESCRICAO_STATUS[s] ?? 'Erro', content: { 'application/json': { schema: ErroSchema } } }]),
      ),
    },
  });

  // ---------- rota Express
  const expressPath = def.path.replace(/\{(\w+)\}/g, ':$1');
  const middlewares: RequestHandler[] = [];
  if (!publico) {
    middlewares.push(autenticar);
    if (perfisPermitidos.length) middlewares.push(autorizar(...perfisPermitidos));
  }
  middlewares.push(...(def.extraMiddlewares ?? []));
  middlewares.push(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const vreq = req as ValidatedRequest;
      vreq.validated = {
        params: validar(def.params, req.params, 'params'),
        query: validar(def.query, req.query, 'query'),
        body: validar(def.body, req.body, 'body'),
        headers: validar(def.headers, req.headers, 'headers'),
      };
      const resultado = await def.handler(vreq as any, res);
      if (res.headersSent) return;
      if (def.success.status === 204 || resultado === undefined) res.status(def.success.status).end();
      else res.status(def.success.status).json(resultado);
    } catch (err) {
      next(err);
    }
  });
  router[def.method](expressPath, ...middlewares);
}
