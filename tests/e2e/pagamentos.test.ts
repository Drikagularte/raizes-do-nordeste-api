import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, como, criarPedido, esperarErro, novaChave, PRODUTO, RECIFE } from '../helpers';

const pedidoSimples = () => criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });

async function pagar(pedidoId: number, simulacao?: string, idempotencyKey?: string) {
  const req = (await como('cliente')).post('/pagamentos');
  if (idempotencyKey) req.set('Idempotency-Key', idempotencyKey);
  return req.send({ pedidoId, ...(simulacao ? { simulacao } : {}) });
}

const assinar = (corpo: string) => crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(corpo).digest('hex');

function webhook(corpo: Record<string, unknown>, assinatura?: string) {
  const bruto = JSON.stringify(corpo);
  return request(app())
    .post('/pagamentos/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Webhook-Signature', assinatura ?? assinar(bruto))
    .send(bruto);
}

describe('Pagamentos (gateway mock + resiliência + webhook)', () => {
  it('RECUSADO -> pedido PAGAMENTO_RECUSADO; nova tentativa APROVADA -> PAGO', async () => {
    const { id } = await pedidoSimples();

    const recusado = await pagar(id, 'RECUSADO');
    expect(recusado.status).toBe(201);
    expect(recusado.body.pagamento).toMatchObject({ status: 'RECUSADO', motivoRecusa: expect.stringContaining('recusada') });
    expect(recusado.body.pedido.status).toBe('PAGAMENTO_RECUSADO');

    const aprovado = await pagar(id, 'APROVADO');
    expect(aprovado.status).toBe(201);
    expect(aprovado.body.pedido.status).toBe('PAGO');

    const lista = await (await como('cliente')).get(`/pedidos/${id}/pagamentos`);
    expect(lista.body.map((p: { status: string }) => p.status)).toEqual(['RECUSADO', 'APROVADO']);

    const hist = await (await como('cliente')).get(`/pedidos/${id}/historico`);
    expect(hist.body.map((h: { statusNovo: string }) => h.statusNovo)).toEqual(['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO', 'PAGO']);
  });

  it('limite de 3 tentativas recusadas -> 409 LIMITE_TENTATIVAS_PAGAMENTO', async () => {
    const { id } = await pedidoSimples();
    for (let i = 0; i < 3; i++) expect((await pagar(id, 'RECUSADO')).status).toBe(201);
    esperarErro(await pagar(id, 'APROVADO'), 409, 'LIMITE_TENTATIVAS_PAGAMENTO');
  });

  it('INDISPONIVEL -> 502 após retries; pagamento fica ERRO e o pedido segue aguardando', async () => {
    const { id } = await pedidoSimples();

    const res = await pagar(id, 'INDISPONIVEL');
    esperarErro(res, 502, 'GATEWAY_PAGAMENTO_INDISPONIVEL');
    expect(res.body.details).toContainEqual({ field: 'pedidoStatus', issue: 'AGUARDANDO_PAGAMENTO' });

    const lista = await (await como('cliente')).get(`/pedidos/${id}/pagamentos`);
    expect(lista.body).toHaveLength(1);
    expect(lista.body[0].status).toBe('ERRO');
    expect(lista.body[0].gateway).toMatchObject({ tentativasGateway: 3 });

    const pedido = await (await como('cliente')).get(`/pedidos/${id}`);
    expect(pedido.body.status).toBe('AGUARDANDO_PAGAMENTO');

    // tolerância a falhas: depois que o provedor volta, o pedido pode ser pago
    const nova = await pagar(id, 'APROVADO');
    expect(nova.status).toBe(201);
    expect(nova.body.pedido.status).toBe('PAGO');
  });

  it('INSTAVEL -> aprovado no retry automático com gateway.tentativasGateway = 2', async () => {
    const { id } = await pedidoSimples();
    const res = await pagar(id, 'INSTAVEL');
    expect(res.status).toBe(201);
    expect(res.body.pagamento.status).toBe('APROVADO');
    expect(res.body.pagamento.gateway.tentativasGateway).toBe(2);
    expect(res.body.pedido.status).toBe('PAGO');
  });

  describe('PENDENTE + webhook assinado', () => {
    let pedidoId: number;
    let transacaoExternaId: string;

    it('PENDENTE mantém o pedido aguardando e bloqueia nova tentativa simultânea', async () => {
      pedidoId = (await pedidoSimples()).id;
      const res = await pagar(pedidoId, 'PENDENTE');
      expect(res.status).toBe(201);
      expect(res.body.pagamento.status).toBe('PENDENTE');
      expect(res.body.pedido.status).toBe('AGUARDANDO_PAGAMENTO');
      transacaoExternaId = res.body.pagamento.transacaoExternaId;
      expect(transacaoExternaId).toMatch(/^mock_/);

      esperarErro(await pagar(pedidoId, 'APROVADO'), 409, 'PAGAMENTO_EM_PROCESSAMENTO');
    });

    it('webhook com assinatura inválida -> 401 ASSINATURA_INVALIDA (nada muda)', async () => {
      const res = await webhook({ transacaoExternaId, status: 'APROVADO' }, 'f'.repeat(64));
      esperarErro(res, 401, 'ASSINATURA_INVALIDA');

      const semHeader = await request(app()).post('/pagamentos/webhook').send({ transacaoExternaId, status: 'APROVADO' });
      esperarErro(semHeader, 401, 'ASSINATURA_INVALIDA');

      const pedido = await (await como('cliente')).get(`/pedidos/${pedidoId}`);
      expect(pedido.body.status).toBe('AGUARDANDO_PAGAMENTO');
    });

    it('assinatura calculada sobre outro corpo -> 401', async () => {
      const assinaturaDeOutro = assinar(JSON.stringify({ transacaoExternaId, status: 'RECUSADO' }));
      esperarErro(await webhook({ transacaoExternaId, status: 'APROVADO' }, assinaturaDeOutro), 401, 'ASSINATURA_INVALIDA');
    });

    it('webhook HMAC válido APROVADO -> pedido PAGO', async () => {
      const res = await webhook({ transacaoExternaId, status: 'APROVADO' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.pagamento.status).toBe('APROVADO');
      expect(res.body.pedido).toEqual({ id: pedidoId, status: 'PAGO' });
    });

    it('webhook repetido é idempotente', async () => {
      const res = await webhook({ transacaoExternaId, status: 'APROVADO' });
      expect(res.status).toBe(200);
      expect(res.body.mensagem).toContain('idempotente');
      expect(res.body.pedido.status).toBe('PAGO');
    });

    it('webhook de transação inexistente -> 404', async () => {
      esperarErro(await webhook({ transacaoExternaId: 'mock_inexistente', status: 'APROVADO' }), 404, 'PAGAMENTO_NAO_ENCONTRADO');
    });
  });

  it('webhook RECUSADO de um PENDENTE -> PAGAMENTO_RECUSADO', async () => {
    const { id } = await pedidoSimples();
    const pend = await pagar(id, 'PENDENTE');
    const res = await webhook({ transacaoExternaId: pend.body.pagamento.transacaoExternaId, status: 'RECUSADO', mensagem: 'Cartão bloqueado' });
    expect(res.status).toBe(200);
    expect(res.body.pagamento).toMatchObject({ status: 'RECUSADO', motivoRecusa: 'Cartão bloqueado' });
    expect(res.body.pedido.status).toBe('PAGAMENTO_RECUSADO');
  });

  it('pagamento de pedido já pago -> 409 PEDIDO_NAO_PAGAVEL', async () => {
    const { id } = await pedidoSimples();
    expect((await pagar(id)).body.pedido.status).toBe('PAGO');
    const res = await pagar(id);
    esperarErro(res, 409, 'PEDIDO_NAO_PAGAVEL');
    expect(res.body.details).toContainEqual({ field: 'pedidoId', issue: 'Status atual: PAGO' });
  });

  it('Idempotency-Key em POST /pagamentos: reenvio devolve 200 com o mesmo pagamento', async () => {
    const { id } = await pedidoSimples();
    const chave = novaChave();
    const r1 = await pagar(id, 'APROVADO', chave);
    expect(r1.status).toBe(201);
    const r2 = await pagar(id, 'APROVADO', chave);
    expect(r2.status).toBe(200);
    expect(r2.headers['idempotent-replay']).toBe('true');
    expect(r2.body.pagamento.id).toBe(r1.body.pagamento.id);
    const lista = await (await como('cliente')).get(`/pedidos/${id}/pagamentos`);
    expect(lista.body).toHaveLength(1);
  });

  it('pagamento de pedido de outro cliente -> 404; GET /pagamentos/{id} respeita o escopo', async () => {
    const { id } = await pedidoSimples();
    esperarErro(await (await como('clienteSemConsentimento')).post('/pagamentos').send({ pedidoId: id }), 404, 'PEDIDO_NAO_ENCONTRADO');

    const pago = await pagar(id);
    const pagamentoId = pago.body.pagamento.id;
    expect((await (await como('cliente')).get(`/pagamentos/${pagamentoId}`)).status).toBe(200);
    esperarErro(await (await como('clienteSemConsentimento')).get(`/pagamentos/${pagamentoId}`), 404, 'PAGAMENTO_NAO_ENCONTRADO');
  });
});
