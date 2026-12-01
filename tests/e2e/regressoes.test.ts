import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, como, criarPedido, esperarErro, novaChave, PRODUTO, RECIFE } from '../helpers';

/** Testes de regressão para problemas encontrados na revisão. */
describe('Regressões', () => {
  it('Idempotency-Key de pagamento não expõe o pagamento de outro cliente (404)', async () => {
    const { id } = await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const chave = novaChave();
    const dono = await (await como('cliente')).post('/pagamentos').set('Idempotency-Key', chave).send({ pedidoId: id });
    expect(dono.status).toBe(201);

    const intruso = await (await como('clienteSemConsentimento')).post('/pagamentos').set('Idempotency-Key', chave).send({ pedidoId: id });
    esperarErro(intruso, 404, 'PEDIDO_NAO_ENCONTRADO');
  });

  it('pagamentos simultâneos do mesmo pedido não cobram duas vezes', async () => {
    const { id } = await criarPedido('cliente', { canalPedido: 'WEB', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.caldoDeCana, quantidade: 1 }] });
    const cliente = await como('cliente');
    const respostas = await Promise.all([cliente.post('/pagamentos').send({ pedidoId: id }), cliente.post('/pagamentos').send({ pedidoId: id })]);
    const status = respostas.map((r) => r.status).sort();
    expect(status[0]).toBe(201);
    expect(status[1]).toBe(409);

    const pagamentos = await cliente.get(`/pedidos/${id}/pagamentos`);
    expect(pagamentos.body.filter((p: { status: string }) => p.status === 'APROVADO')).toHaveLength(1);
    expect(pagamentos.body.some((p: { status: string }) => p.status === 'PENDENTE')).toBe(false);
  });

  it('após 502 (gateway indisponível), repetir com a MESMA Idempotency-Key tenta de novo no gateway', async () => {
    const { id } = await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const chave = novaChave();
    const cliente = await como('cliente');
    const falha = await cliente.post('/pagamentos').set('Idempotency-Key', chave).send({ pedidoId: id, simulacao: 'INDISPONIVEL' });
    esperarErro(falha, 502, 'GATEWAY_PAGAMENTO_INDISPONIVEL');

    const novaTentativa = await cliente.post('/pagamentos').set('Idempotency-Key', chave).send({ pedidoId: id });
    expect(novaTentativa.status).toBe(201);
    expect(novaTentativa.headers['idempotent-replay']).toBeUndefined();
    expect(novaTentativa.body).not.toHaveProperty('replay');
    expect(novaTentativa.body.pedido.status).toBe('PAGO');

    const replay = await cliente.post('/pagamentos').set('Idempotency-Key', chave).send({ pedidoId: id });
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.body.pagamento.id).toBe(novaTentativa.body.pagamento.id);
  });

  it('charset não suportado responde 415 no formato padrão (não 500)', async () => {
    const res = await request(app()).post('/auth/login').set('Content-Type', 'application/json; charset=latin9').send('{"a":1}');
    esperarErro(res, 415, 'MIDIA_NAO_SUPORTADA');
  });

  it('apenasIndisponiveis inclui produto inativo com saldo positivo', async () => {
    const admin = await como('admin');
    const criado = await admin.post('/produtos').send({ nome: `Produto Teste ${Date.now()}`, categoria: 'TESTE', preco: 5 });
    expect(criado.status).toBe(201);
    await admin.post('/estoque/movimentacoes').send({ unidadeId: RECIFE, produtoId: criado.body.id, tipo: 'ENTRADA', quantidade: 5 });
    await admin.delete(`/produtos/${criado.body.id}`);

    const res = await admin.get(`/estoque?unidadeId=${RECIFE}&apenasIndisponiveis=true&limit=100`);
    expect(res.status).toBe(200);
    const linha = res.body.data.find((e: { produtoId: number }) => e.produtoId === criado.body.id);
    expect(linha).toMatchObject({ quantidade: 5, disponivel: false });
  });
});
