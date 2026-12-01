import { describe, expect, it } from 'vitest';
import { como, esperarErro, PRODUTO, RECIFE, saldoEstoque, saldoPontos, USUARIOS } from '../helpers';

/**
 * Fluxo crítico ponta a ponta:
 * cliente cria pedido no TOTEM com cupom -> paga (mock APROVADO) -> cozinha prepara ->
 * pedido pronto -> atendente entrega -> histórico completo.
 */
describe('Fluxo crítico do pedido (TOTEM + TOTEM5 + pagamento + preparo + entrega)', () => {
  let pedidoId: number;
  let estoqueAntes: number;
  let pontosAntes: number;

  it('cliente cria pedido TOTEM com TOTEM5 -> 201, total correto e estoque baixado', async () => {
    estoqueAntes = await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne);
    pontosAntes = await saldoPontos('cliente');

    const res = await (await como('cliente'))
      .post('/pedidos')
      .send({ canalPedido: 'TOTEM', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.tapiocaCarne, quantidade: 2 }], codigoPromocao: 'totem5' });

    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.headers.location).toBe(`/pedidos/${res.body.id}`);
    expect(res.body).toMatchObject({
      status: 'AGUARDANDO_PAGAMENTO',
      canalPedido: 'TOTEM',
      unidade: { id: RECIFE },
      clienteId: USUARIOS.cliente.id,
      formaPagamento: 'MOCK',
      subtotal: 49.8,
      desconto: 5,
      total: 44.8,
      codigoPromocao: 'TOTEM5',
      pontosResgatados: 0,
      pontosGerados: 0,
    });
    expect(res.body.itens).toEqual([
      expect.objectContaining({ produtoId: PRODUTO.tapiocaCarne, quantidade: 2, precoUnitario: 24.9, subtotal: 49.8 }),
    ]);
    pedidoId = res.body.id;

    expect(await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne)).toBe(estoqueAntes - 2);
  });

  it('cozinha não pode iniciar preparo antes do pagamento (409)', async () => {
    const res = await (await como('cozinhaRecife')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'EM_PREPARO' });
    esperarErro(res, 409, 'TRANSICAO_STATUS_INVALIDA');
  });

  it('ninguém define PAGO manualmente (409)', async () => {
    const res = await (await como('admin')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'PAGO' });
    esperarErro(res, 409, 'TRANSICAO_STATUS_INVALIDA');
  });

  it('pagamento APROVADO -> pedido PAGO e pontos creditados', async () => {
    const res = await (await como('cliente')).post('/pagamentos').send({ pedidoId, simulacao: 'APROVADO' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.pedido).toEqual({ id: pedidoId, status: 'PAGO' });
    expect(res.body.pagamento).toMatchObject({ pedidoId, valor: 44.8, status: 'APROVADO', provedor: expect.any(String) });
    expect(res.body.pagamento.transacaoExternaId).toMatch(/^mock_/);
    expect(res.body.pagamento.gateway).toMatchObject({ status: 'APROVADO', codigoRetorno: '00', tentativasGateway: 1 });

    const pedido = await (await como('cliente')).get(`/pedidos/${pedidoId}`);
    expect(pedido.body.status).toBe('PAGO');
    expect(pedido.body.pontosGerados).toBe(44);
    expect(await saldoPontos('cliente')).toBe(pontosAntes + 44);

    const extrato = await (await como('cliente')).get('/fidelidade/extrato');
    expect(extrato.body.data).toContainEqual(expect.objectContaining({ tipo: 'ACUMULO', pontos: 44, pedidoId }));
  });

  it('cozinha: PAGO -> EM_PREPARO -> PRONTO', async () => {
    const cozinha = await como('cozinhaRecife');
    const r1 = await cozinha.patch(`/pedidos/${pedidoId}/status`).send({ status: 'EM_PREPARO' });
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    expect(r1.body.status).toBe('EM_PREPARO');

    const r2 = await cozinha.patch(`/pedidos/${pedidoId}/status`).send({ status: 'PRONTO' });
    expect(r2.status).toBe(200);
    expect(r2.body.status).toBe('PRONTO');
  });

  it('cozinha tentando ENTREGUE -> 403', async () => {
    const res = await (await como('cozinhaRecife')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'ENTREGUE' });
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('cliente não altera status (403 pelo RBAC da rota)', async () => {
    const res = await (await como('cliente')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'ENTREGUE' });
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('atendente marca ENTREGUE', async () => {
    const res = await (await como('atendenteRecife')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'ENTREGUE' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ENTREGUE');
  });

  it('pedido entregue é final: não aceita nova transição nem cancelamento', async () => {
    esperarErro(await (await como('admin')).patch(`/pedidos/${pedidoId}/status`).send({ status: 'PRONTO' }), 409, 'TRANSICAO_STATUS_INVALIDA');
    esperarErro(await (await como('admin')).post(`/pedidos/${pedidoId}/cancelamento`).send({ motivo: 'Teste' }), 409, 'TRANSICAO_STATUS_INVALIDA');
  });

  it('histórico registra todas as transições, em ordem, com o autor', async () => {
    const res = await (await como('cliente')).get(`/pedidos/${pedidoId}/historico`);
    expect(res.status).toBe(200);
    expect(res.body.map((h: { statusAnterior: string | null; statusNovo: string }) => [h.statusAnterior, h.statusNovo])).toEqual([
      [null, 'AGUARDANDO_PAGAMENTO'],
      ['AGUARDANDO_PAGAMENTO', 'PAGO'],
      ['PAGO', 'EM_PREPARO'],
      ['EM_PREPARO', 'PRONTO'],
      ['PRONTO', 'ENTREGUE'],
    ]);
    expect(res.body[0].usuarioId).toBe(USUARIOS.cliente.id);
    expect(res.body[2].usuarioId).toBe(USUARIOS.cozinhaRecife.id);
    expect(res.body[4].usuarioId).toBe(USUARIOS.atendenteRecife.id);
  });

  it('escopo: outro cliente não enxerga o pedido (404)', async () => {
    const res = await (await como('clienteSemConsentimento')).get(`/pedidos/${pedidoId}`);
    esperarErro(res, 404, 'PEDIDO_NAO_ENCONTRADO');
  });

  it('escopo: gerente de outra unidade não enxerga o pedido (404)', async () => {
    const res = await (await como('gerenteFortaleza')).get(`/pedidos/${pedidoId}`);
    esperarErro(res, 404, 'PEDIDO_NAO_ENCONTRADO');
  });
});
