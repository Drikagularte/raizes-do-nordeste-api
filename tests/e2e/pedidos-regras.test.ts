import { describe, expect, it } from 'vitest';
import { como, criarPedido, esperarErro, FORTALEZA, NATAL_INATIVA, novaChave, PRODUTO, RECIFE, saldoEstoque, saldoPontos, USUARIOS } from '../helpers';

describe('Regras de criação de pedido', () => {
  it('Idempotency-Key: reenvio devolve 200 com o mesmo pedido e o estoque é baixado uma única vez', async () => {
    const antes = await saldoEstoque(RECIFE, PRODUTO.caldoDeCana);
    const chave = novaChave();
    const body = { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.caldoDeCana, quantidade: 2 }] };

    const r1 = await (await como('cliente')).post('/pedidos').set('Idempotency-Key', chave).send(body);
    expect(r1.status).toBe(201);
    expect(r1.headers['idempotent-replay']).toBeUndefined();

    const r2 = await (await como('cliente')).post('/pedidos').set('Idempotency-Key', chave).send(body);
    expect(r2.status).toBe(200);
    expect(r2.headers['idempotent-replay']).toBe('true');
    expect(r2.body.id).toBe(r1.body.id);

    expect(await saldoEstoque(RECIFE, PRODUTO.caldoDeCana)).toBe(antes - 2);
  });

  it('Idempotency-Key usada por outro usuário -> 409 IDEMPOTENCY_KEY_EM_USO', async () => {
    const chave = novaChave();
    const body = { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] };
    expect((await (await como('cliente')).post('/pedidos').set('Idempotency-Key', chave).send(body)).status).toBe(201);
    const res = await (await como('clienteSemConsentimento')).post('/pedidos').set('Idempotency-Key', chave).send(body);
    esperarErro(res, 409, 'IDEMPOTENCY_KEY_EM_USO');
  });

  it('estoque insuficiente (Acarajé de Recife tem 2, pedido de 3) -> 409 com details', async () => {
    const antes = await saldoEstoque(RECIFE, PRODUTO.acaraje);
    const res = await (await como('cliente'))
      .post('/pedidos')
      .send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }, { produtoId: PRODUTO.acaraje, quantidade: 3 }] });
    esperarErro(res, 409, 'ESTOQUE_INSUFICIENTE');
    expect(res.body.details).toEqual([{ field: 'itens[1].quantidade', issue: `Disponível: ${antes}` }]);
    // nada foi reservado
    expect(await saldoEstoque(RECIFE, PRODUTO.acaraje)).toBe(antes);
  });

  it('produto inexistente -> 404 PRODUTO_NAO_ENCONTRADO', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: 9999, quantidade: 1 }] });
    esperarErro(res, 404, 'PRODUTO_NAO_ENCONTRADO');
    expect(res.body.details[0].field).toBe('itens[0].produtoId');
  });

  it('produto inativo (Cocada, id 10) não é vendável -> 404', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: 10, quantidade: 1 }] });
    esperarErro(res, 404, 'PRODUTO_NAO_ENCONTRADO');
  });

  it('unidade inativa (Natal) -> 404 UNIDADE_NAO_ENCONTRADA', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ canalPedido: 'APP', unidadeId: NATAL_INATIVA, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    esperarErro(res, 404, 'UNIDADE_NAO_ENCONTRADA');
  });

  it('cliente usando canal BALCAO -> 403 CANAL_NAO_PERMITIDO', async () => {
    const res = await (await como('cliente')).post('/pedidos').send({ canalPedido: 'BALCAO', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    esperarErro(res, 403, 'CANAL_NAO_PERMITIDO');
  });

  it('cliente não cria pedido em nome de outro cliente -> 403', async () => {
    const res = await (await como('cliente'))
      .post('/pedidos')
      .send({ canalPedido: 'APP', unidadeId: RECIFE, clienteId: USUARIOS.clienteSemConsentimento.id, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('atendente registra BALCAO na própria unidade (201), mas não em outra unidade (403)', async () => {
    const ok = await (await como('atendenteRecife'))
      .post('/pedidos')
      .send({ canalPedido: 'BALCAO', unidadeId: RECIFE, clienteId: USUARIOS.cliente.id, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ canalPedido: 'BALCAO', clienteId: USUARIOS.cliente.id });

    const res = await (await como('atendenteRecife')).post('/pedidos').send({ canalPedido: 'BALCAO', unidadeId: FORTALEZA, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    esperarErro(res, 403, 'ACESSO_NEGADO');
  });

  it('promoção expirada (SAOJOAO2025) -> 422 PROMOCAO_INVALIDA', async () => {
    const res = await (await como('cliente'))
      .post('/pedidos')
      .send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }], codigoPromocao: 'SAOJOAO2025' });
    esperarErro(res, 422, 'PROMOCAO_INVALIDA');
    expect(res.body.details).toEqual([{ field: 'codigoPromocao', issue: 'Promoção fora do período de vigência.' }]);
  });

  it('TOTEM5 fora do canal TOTEM ou abaixo do mínimo -> 422; código inexistente -> 422', async () => {
    const cliente = await como('cliente');
    const canal = await cliente.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.tapiocaCarne, quantidade: 2 }], codigoPromocao: 'TOTEM5' });
    esperarErro(canal, 422, 'PROMOCAO_INVALIDA');
    const minimo = await cliente.post('/pedidos').send({ canalPedido: 'TOTEM', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }], codigoPromocao: 'TOTEM5' });
    esperarErro(minimo, 422, 'PROMOCAO_INVALIDA');
    expect(minimo.body.details[0].issue).toContain('Valor mínimo');
    const inexistente = await cliente.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }], codigoPromocao: 'NAOEXISTE' });
    esperarErro(inexistente, 422, 'PROMOCAO_INVALIDA');
  });

  it('BEMVINDO10 aplica 10% e itens repetidos são consolidados', async () => {
    const p = await criarPedido('cliente', {
      canalPedido: 'WEB',
      unidadeId: RECIFE,
      itens: [
        { produtoId: PRODUTO.sucoCaja, quantidade: 1 },
        { produtoId: PRODUTO.sucoCaja, quantidade: 1 },
      ],
      codigoPromocao: 'BEMVINDO10',
    });
    expect(p).toMatchObject({ subtotal: 19.8, desconto: 1.98, total: 17.82 });
    expect((p as unknown as { itens: unknown[] }).itens).toHaveLength(1);
  });

  it('filtro GET /pedidos?canalPedido=TOTEM retorna apenas pedidos do totem', async () => {
    const totem = await criarPedido('cliente', { canalPedido: 'TOTEM', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const res = await (await como('cliente')).get('/pedidos?canalPedido=TOTEM&limit=100');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data.every((p: { canalPedido: string }) => p.canalPedido === 'TOTEM')).toBe(true);
    expect(res.body.data.map((p: { id: number }) => p.id)).toContain(totem.id);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 100 });

    esperarErro(await (await como('cliente')).get('/pedidos?canalPedido=FAX'), 422);
  });

  it('escopo da listagem: cliente só vê os próprios pedidos', async () => {
    const res = await (await como('clienteSemConsentimento')).get('/pedidos?limit=100');
    expect(res.status).toBe(200);
    expect(res.body.data.every((p: { clienteId: number }) => p.clienteId === USUARIOS.clienteSemConsentimento.id)).toBe(true);
  });
});

describe('Fidelidade e cancelamento', () => {
  it('resgate sem consentimento -> 409 FIDELIDADE_SEM_CONSENTIMENTO', async () => {
    const res = await (await como('clienteSemConsentimento'))
      .post('/pedidos')
      .send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.baiaoDeDois, quantidade: 1 }], pontosResgatar: 100 });
    esperarErro(res, 409, 'FIDELIDADE_SEM_CONSENTIMENTO');
  });

  it('resgate abaixo do mínimo ou acima de 50% do pedido -> 422', async () => {
    const cliente = await como('cliente');
    const minimo = await cliente.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.baiaoDeDois, quantidade: 1 }], pontosResgatar: 50 });
    esperarErro(minimo, 422);
    const limite = await cliente.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }], pontosResgatar: 100 });
    esperarErro(limite, 422);
    expect(limite.body.details[0].field).toBe('pontosResgatar');
  });

  it('cancelamento pelo cliente devolve o estoque e os pontos resgatados', async () => {
    const estoqueAntes = await saldoEstoque(RECIFE, PRODUTO.baiaoDeDois);
    const pontosAntes = await saldoPontos('cliente');
    expect(pontosAntes).toBeGreaterThanOrEqual(100);

    const pedido = await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.baiaoDeDois, quantidade: 1 }], pontosResgatar: 100 });
    expect(pedido).toMatchObject({ subtotal: 34.9, desconto: 10, total: 24.9, pontosResgatados: 100 });
    expect(await saldoEstoque(RECIFE, PRODUTO.baiaoDeDois)).toBe(estoqueAntes - 1);
    expect(await saldoPontos('cliente')).toBe(pontosAntes - 100);

    const semMotivo = await (await como('cliente')).post(`/pedidos/${pedido.id}/cancelamento`).send({});
    esperarErro(semMotivo, 422);

    const res = await (await como('cliente')).post(`/pedidos/${pedido.id}/cancelamento`).send({ motivo: 'Desisti da compra' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELADO');

    expect(await saldoEstoque(RECIFE, PRODUTO.baiaoDeDois)).toBe(estoqueAntes);
    expect(await saldoPontos('cliente')).toBe(pontosAntes);

    const extrato = await (await como('cliente')).get('/fidelidade/extrato?limit=100');
    const doPedido = extrato.body.data.filter((t: { pedidoId: number }) => t.pedidoId === pedido.id);
    expect(doPedido.map((t: { tipo: string; pontos: number }) => [t.tipo, t.pontos]).sort()).toEqual([
      ['ESTORNO', 100],
      ['RESGATE', -100],
    ]);
  });

  it('cliente não cancela pedido já pago (403); atendente cancela, estorna pagamento e retira pontos ganhos', async () => {
    const estoqueAntes = await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne);
    const pontosAntes = await saldoPontos('cliente');
    const pedido = await criarPedido('cliente', { canalPedido: 'PICKUP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.tapiocaCarne, quantidade: 1 }] });
    const pago = await (await como('cliente')).post('/pagamentos').send({ pedidoId: pedido.id });
    expect(pago.body.pedido.status).toBe('PAGO');
    expect(await saldoPontos('cliente')).toBe(pontosAntes + 24);

    esperarErro(await (await como('cliente')).post(`/pedidos/${pedido.id}/cancelamento`).send({ motivo: 'Mudei de ideia' }), 403, 'ACESSO_NEGADO');

    const res = await (await como('atendenteRecife')).patch(`/pedidos/${pedido.id}/status`).send({ status: 'CANCELADO', motivo: 'Produto indisponível' });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('CANCELADO');

    expect(await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne)).toBe(estoqueAntes);
    expect(await saldoPontos('cliente')).toBe(pontosAntes);
    const pagamentos = await (await como('cliente')).get(`/pedidos/${pedido.id}/pagamentos`);
    expect(pagamentos.body.map((p: { status: string }) => p.status)).toEqual(['ESTORNADO']);
  });

  it('cancelar via PATCH sem motivo -> 422', async () => {
    const pedido = await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const res = await (await como('atendenteRecife')).patch(`/pedidos/${pedido.id}/status`).send({ status: 'CANCELADO' });
    esperarErro(res, 422);
    expect(res.body.details[0].field).toBe('motivo');
  });
});
