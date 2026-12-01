import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { mascararEmail } from '../../src/domain/usuario/lgpd';
import { app, como, criarPedido, emailUnico, esperarErro, login, PRODUTO, RECIFE, USUARIOS } from '../helpers';

interface Auditoria {
  acao: string;
  entidade: string;
  entidadeId: string | null;
  usuarioId: number | null;
  perfil: string | null;
  detalhes: Record<string, unknown> | null;
  requestId: string | null;
}

async function auditoria(query: string): Promise<Auditoria[]> {
  const res = await (await como('admin')).get(`/auditoria?limit=100&${query}`);
  expect(res.status).toBe(200);
  return res.body.data as Auditoria[];
}

describe('LGPD', () => {
  it('GET /usuarios (admin) retorna e-mail e telefone mascarados', async () => {
    const res = await (await como('admin')).get('/usuarios?limit=100');
    expect(res.status).toBe(200);
    const maria = res.body.data.find((u: { id: number }) => u.id === USUARIOS.cliente.id);
    expect(maria.email).toBe('cl*****@raizes.com');
    expect(maria.telefone).toBe('*******0000');
    for (const u of res.body.data) {
      expect(u.email).toContain('*');
      expect(u).not.toHaveProperty('senhaHash');
    }
  });

  it('nenhuma resposta de usuário contém senhaHash', async () => {
    const respostas = [
      await (await como('admin')).get('/usuarios?limit=100'),
      await (await como('admin')).get(`/usuarios/${USUARIOS.cliente.id}`),
      await (await como('cliente')).get('/usuarios/me'),
      await (await como('cliente')).get('/usuarios/me/dados'),
      await request(app()).post('/auth/login').send({ email: USUARIOS.cliente.email, senha: 'Senha@123' }),
      await request(app()).post('/auth/registro').send({ nome: 'Sem Hash', email: emailUnico('semhash'), senha: 'Senha@123' }),
    ];
    for (const r of respostas) {
      expect(r.status).toBeLessThan(300);
      expect(r.text).not.toContain('senhaHash');
      expect(r.text).not.toMatch(/\$2[aby]\$/); // nenhum hash bcrypt vaza
    }
  });

  it('exportação de dados do titular (portabilidade)', async () => {
    await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const res = await (await como('cliente')).get('/usuarios/me/dados');
    expect(res.status).toBe(200);
    expect(res.body.titular).toMatchObject({ id: USUARIOS.cliente.id, email: USUARIOS.cliente.email, perfil: 'CLIENTE' });
    expect(res.body.consentimentos.map((c: { tipo: string }) => c.tipo)).toEqual(expect.arrayContaining(['FIDELIDADE', 'MARKETING']));
    expect(res.body.pedidos.length).toBeGreaterThan(0);
    expect(res.body.fidelidade.length).toBeGreaterThan(0);
    expect(Number.isNaN(Date.parse(res.body.geradoEm))).toBe(false);

    const registros = await auditoria(`acao=DADOS_EXPORTADOS&entidadeId=${USUARIOS.cliente.id}`);
    expect(registros.length).toBeGreaterThan(0);
  });

  it('consentimentos: revogar e conceder fidelidade', async () => {
    const email = emailUnico('consent');
    const reg = await request(app()).post('/auth/registro').send({ nome: 'Consentimento Teste', email, senha: 'Senha@123' });
    expect(reg.status).toBe(201);
    expect(reg.body.consentimentoFidelidade).toBe(false);
    const { accessToken } = await login(email);
    const titular = await como({ token: accessToken });

    const put = await titular.put('/usuarios/me/consentimentos').send({ fidelidade: true });
    expect(put.status).toBe(200);
    expect(put.body.fidelidade.concedido).toBe(true);
    expect((await titular.get('/fidelidade/saldo')).body.consentimentoFidelidade).toBe(true);
  });

  it('anonimização: login posterior falha e o token antigo passa a dar 401', async () => {
    const email = emailUnico('anonimizar');
    const reg = await request(app())
      .post('/auth/registro')
      .send({ nome: 'Titular Que Sai', email, senha: 'Senha@123', telefone: '81988887777', consentimentoFidelidade: true });
    expect(reg.status).toBe(201);
    const id = reg.body.id as number;
    const sessao = await login(email);
    const titular = await como({ token: sessao.accessToken });
    const pedido = await criarPedidoComToken(sessao.accessToken);

    const del = await titular.delete('/usuarios/me');
    expect(del.status).toBe(204);

    esperarErro(await request(app()).post('/auth/login').send({ email, senha: 'Senha@123' }), 401, 'CREDENCIAIS_INVALIDAS');
    esperarErro(await titular.get('/usuarios/me'), 401, 'TOKEN_INVALIDO');
    esperarErro(await request(app()).post('/auth/refresh').send({ refreshToken: sessao.refreshToken }), 401, 'REFRESH_TOKEN_INVALIDO');

    // Dados pessoais substituídos; pedido mantido (obrigação fiscal)
    const admin = await como('admin');
    const dados = await admin.get(`/usuarios/${id}`);
    expect(dados.body).toMatchObject({ nome: 'Titular anonimizado', email: `anonimizado-${id}@anonimizado.local`, telefone: null, ativo: false, saldoPontos: 0 });
    expect((await admin.get(`/pedidos/${pedido}`)).status).toBe(200);

    expect((await auditoria(`acao=USUARIO_ANONIMIZADO&entidadeId=${id}`)).length).toBe(1);
  });
});

async function criarPedidoComToken(accessToken: string): Promise<number> {
  const res = await (await como({ token: accessToken }))
    .post('/pedidos')
    .send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
  expect(res.status).toBe(201);
  return res.body.id;
}

describe('Auditoria', () => {
  it('criação de pedido e mudança de status ficam na trilha com entidadeId do pedido', async () => {
    const pedido = await criarPedido('cliente', { canalPedido: 'TOTEM', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    expect((await (await como('cliente')).post('/pagamentos').send({ pedidoId: pedido.id })).status).toBe(201);
    expect((await (await como('cozinhaRecife')).patch(`/pedidos/${pedido.id}/status`).send({ status: 'EM_PREPARO' })).status).toBe(200);

    const registros = await auditoria(`entidade=Pedido&entidadeId=${pedido.id}`);
    const acoes = registros.map((r) => r.acao);
    expect(acoes).toContain('PEDIDO_CRIADO');
    expect(acoes).toContain('PEDIDO_STATUS_ALTERADO');
    for (const r of registros) expect(r.entidadeId).toBe(String(pedido.id));

    const criado = registros.find((r) => r.acao === 'PEDIDO_CRIADO')!;
    expect(criado).toMatchObject({ usuarioId: USUARIOS.cliente.id, perfil: 'CLIENTE' });
    expect(criado.detalhes).toMatchObject({ canalPedido: 'TOTEM', unidadeId: RECIFE });
    expect(criado.requestId).toBeTruthy();

    const status = registros.find((r) => r.acao === 'PEDIDO_STATUS_ALTERADO')!;
    expect(status).toMatchObject({ usuarioId: USUARIOS.cozinhaRecife.id, perfil: 'COZINHA', detalhes: { de: 'PAGO', para: 'EM_PREPARO' } });

    const pagamentos = await auditoria('entidade=Pagamento&acao=PAGAMENTO_APROVADO');
    expect(pagamentos.some((r) => r.detalhes?.pedidoId === pedido.id)).toBe(true);
  });

  it('GET /usuarios/{id} (somente ADMIN) gera DADOS_PESSOAIS_ACESSADOS; gerente recebe 403', async () => {
    const antes = (await auditoria(`acao=DADOS_PESSOAIS_ACESSADOS&entidadeId=${USUARIOS.clienteSemConsentimento.id}`)).length;
    esperarErro(await (await como('gerenteRecife')).get(`/usuarios/${USUARIOS.clienteSemConsentimento.id}`), 403, 'ACESSO_NEGADO');

    const res = await (await como('admin')).get(`/usuarios/${USUARIOS.clienteSemConsentimento.id}`);
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(USUARIOS.clienteSemConsentimento.email);

    const depois = await auditoria(`acao=DADOS_PESSOAIS_ACESSADOS&entidadeId=${USUARIOS.clienteSemConsentimento.id}`);
    expect(depois.length).toBe(antes + 1);
    expect(depois[0]).toMatchObject({ entidade: 'Usuario', usuarioId: USUARIOS.admin.id, perfil: 'ADMIN' });
  });

  it('login com falha é auditado com e-mail mascarado', async () => {
    await request(app()).post('/auth/login').send({ email: USUARIOS.clienteSemConsentimento.email, senha: 'errada123' });
    const falhas = await auditoria('acao=LOGIN_FALHA');
    expect(falhas.length).toBeGreaterThan(0);
    expect(falhas[0].detalhes).toEqual({ email: mascararEmail(USUARIOS.clienteSemConsentimento.email) });
    expect(falhas[0].detalhes?.email).toMatch(/^cl\*+@raizes\.com$/);
    expect(JSON.stringify(falhas)).not.toContain('errada123');
  });
});
