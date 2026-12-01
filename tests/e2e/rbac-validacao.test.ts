import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, como, esperarErro, PRODUTO, RECIFE } from '../helpers';

const pedidoValido = { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] };

describe('RBAC: autenticação e autorização', () => {
  it('sem token -> 401 NAO_AUTENTICADO', async () => {
    const res = await request(app()).get('/pedidos');
    esperarErro(res, 401, 'NAO_AUTENTICADO');
  });

  it('token malformado -> 401 TOKEN_INVALIDO', async () => {
    const res = await request(app()).get('/pedidos').set('Authorization', 'Bearer abc.def.ghi');
    esperarErro(res, 401, 'TOKEN_INVALIDO');
  });

  it('token assinado com outro segredo -> 401 TOKEN_INVALIDO', async () => {
    const forjado = jwt.sign({ perfil: 'ADMIN', unidadeId: null }, 'segredo-de-um-atacante-com-mais-de-32-chars', {
      subject: '1',
      issuer: 'raizes-do-nordeste-api',
      expiresIn: 600,
    });
    const res = await request(app()).get('/usuarios').set('Authorization', `Bearer ${forjado}`);
    esperarErro(res, 401, 'TOKEN_INVALIDO');
  });

  it('token expirado -> 401 TOKEN_EXPIRADO', async () => {
    const expirado = jwt.sign({ perfil: 'ADMIN', unidadeId: null }, process.env.JWT_SECRET!, {
      subject: '1',
      issuer: 'raizes-do-nordeste-api',
      expiresIn: -10,
    });
    const res = await request(app()).get('/usuarios').set('Authorization', `Bearer ${expirado}`);
    esperarErro(res, 401, 'TOKEN_EXPIRADO');
  });

  it('cliente em POST /produtos -> 403 ACESSO_NEGADO', async () => {
    const res = await (await como('cliente')).post('/produtos').send({ nome: 'Cartola', categoria: 'SOBREMESAS', preco: 16.5 });
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('cozinha não pode criar pedido; cliente não lista usuários nem auditoria', async () => {
    esperarErro(await (await como('cozinhaRecife')).post('/pedidos').send(pedidoValido), 403, 'ACESSO_NEGADO');
    esperarErro(await (await como('cliente')).get('/usuarios'), 403, 'ACESSO_NEGADO');
    esperarErro(await (await como('gerenteRecife')).get('/auditoria'), 403, 'ACESSO_NEGADO');
  });

  it('rotas públicas não exigem token', async () => {
    expect((await request(app()).get('/health')).body).toMatchObject({ status: 'ok', banco: 'ok' });
    expect((await request(app()).get('/unidades')).status).toBe(200);
    expect((await request(app()).get(`/unidades/${RECIFE}/cardapio`)).status).toBe(200);
  });
});

describe('Validação de entrada', () => {
  it('canalPedido ausente -> 422 com details[].field = canalPedido', async () => {
    const { canalPedido: _omitido, ...semCanal } = pedidoValido;
    const res = await (await como('cliente')).post('/pedidos').send(semCanal);
    esperarErro(res, 422, 'VALIDACAO_FALHOU');
    const detalhe = res.body.details.find((d: { field: string }) => d.field === 'canalPedido');
    expect(detalhe).toBeDefined();
    expect(detalhe.issue).toContain('APP, TOTEM, BALCAO, PICKUP, WEB');
  });

  it('canalPedido inválido -> 422 com details[].field = canalPedido', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ ...pedidoValido, canalPedido: 'DRONE' });
    esperarErro(res, 422, 'VALIDACAO_FALHOU');
    expect(res.body.details.map((d: { field: string }) => d.field)).toContain('canalPedido');
  });

  it('quantidade negativa -> 422 em itens[0].quantidade', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ ...pedidoValido, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: -2 }] });
    esperarErro(res, 422, 'VALIDACAO_FALHOU');
    expect(res.body.details).toContainEqual({ field: 'itens[0].quantidade', issue: 'quantidade deve ser no mínimo 1' });
  });

  it('itens vazio e unidadeId não numérico -> 422 com múltiplos detalhes', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ canalPedido: 'APP', unidadeId: 'um', itens: [] });
    esperarErro(res, 422);
    const campos = res.body.details.map((d: { field: string }) => d.field);
    expect(campos).toEqual(expect.arrayContaining(['unidadeId', 'itens']));
  });

  it('e-mail inválido no login -> 422 em email', async () => {
    const res = await request(app()).post('/auth/login').send({ email: 'nao-e-email', senha: 'x' });
    esperarErro(res, 422, 'VALIDACAO_FALHOU');
    expect(res.body.details).toContainEqual({ field: 'email', issue: 'E-mail inválido' });
  });

  it('e-mail inválido no cadastro -> 422 em email', async () => {
    const res = await request(app()).post('/auth/registro').send({ nome: 'Fulano', email: 'fulano@', senha: 'Senha@123' });
    esperarErro(res, 422);
    expect(res.body.details.map((d: { field: string }) => d.field)).toContain('email');
  });

  it('JSON malformado -> 400 JSON_INVALIDO', async () => {
    const res = await request(app()).post('/auth/login').set('Content-Type', 'application/json').send('{"email": "a@b.com", ');
    esperarErro(res, 400, 'JSON_INVALIDO');
  });

  it('parâmetro de rota inválido -> 422', async () => {
    const res = await (await como('admin')).get('/pedidos/abc');
    esperarErro(res, 422);
    expect(res.body.details[0].field).toBe('id');
  });

  it('rota inexistente -> 404 ROTA_NAO_ENCONTRADA no formato padrão', async () => {
    const res = await request(app()).get('/nao-existe?x=1');
    esperarErro(res, 404, 'ROTA_NAO_ENCONTRADA');
    expect(res.body.path).toBe('/nao-existe');
  });

  it('X-Request-Id enviado pelo cliente é propagado na resposta de erro', async () => {
    const res = await request(app()).get('/pedidos').set('X-Request-Id', 'correlacao-12345');
    esperarErro(res, 401);
    expect(res.body.requestId).toBe('correlacao-12345');
  });
});

describe('Documentação OpenAPI', () => {
  it('/openapi.json contém os paths principais e o schema Erro', async () => {
    const res = await request(app()).get('/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    const paths = Object.keys(res.body.paths);
    for (const p of [
      '/auth/login',
      '/auth/refresh',
      '/pedidos',
      '/pedidos/{id}',
      '/pedidos/{id}/status',
      '/pedidos/{id}/historico',
      '/pagamentos',
      '/pagamentos/webhook',
      '/estoque',
      '/estoque/movimentacoes',
      '/unidades/{id}/cardapio',
      '/usuarios/me/dados',
      '/auditoria',
    ]) {
      expect(paths).toContain(p);
    }
    const erro = res.body.components.schemas.Erro;
    expect(erro).toBeDefined();
    expect(Object.keys(erro.properties).sort()).toEqual(['details', 'error', 'message', 'path', 'requestId', 'timestamp']);
    expect(res.body.components.securitySchemes.bearerAuth).toMatchObject({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });
    expect(res.body.paths['/pedidos'].post.responses['422'].content['application/json'].schema).toEqual({ $ref: '#/components/schemas/Erro' });
  });
});
