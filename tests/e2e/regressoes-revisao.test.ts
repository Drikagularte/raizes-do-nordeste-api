import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { pedidoService } from '../../src/application/services/pedido.service';
import { prisma } from '../../src/infrastructure/database/prisma';
import { app, como, criarPedido, emailUnico, esperarErro, login, novaChave, PRODUTO, RECIFE, saldoEstoque, saldoPontos } from '../helpers';

/** Regressões dos achados da revisão independente de código. */

const assinar = (corpo: string) => crypto.createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(corpo).digest('hex');

async function novoCliente(consentimentoFidelidade = false) {
  const email = emailUnico('revisao');
  const reg = await request(app()).post('/auth/registro').send({ nome: 'Cliente Revisão', email, senha: 'Senha@123', consentimentoFidelidade });
  expect(reg.status).toBe(201);
  const sessao = await login(email);
  return { id: reg.body.id as number, token: sessao.accessToken, refreshToken: sessao.refreshToken };
}

describe('Regressões da revisão independente', () => {
  it('webhooks APROVADO simultâneos: um processa, os demais são idempotentes (pedido PAGO e pagamento APROVADO)', async () => {
    const { id } = await criarPedido('cliente', { canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const pendente = await (await como('cliente')).post('/pagamentos').send({ pedidoId: id, simulacao: 'PENDENTE' });
    expect(pendente.status).toBe(201);
    const corpo = JSON.stringify({ transacaoExternaId: pendente.body.pagamento.transacaoExternaId, status: 'APROVADO' });

    const respostas = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app()).post('/pagamentos/webhook').set('Content-Type', 'application/json').set('X-Webhook-Signature', assinar(corpo)).send(corpo),
      ),
    );
    expect(respostas.every((r) => r.status === 200)).toBe(true);
    expect(respostas.every((r) => r.body.pagamento.status === 'APROVADO' && r.body.pedido.status === 'PAGO')).toBe(true);

    const pagamentos = await (await como('cliente')).get(`/pedidos/${id}/pagamentos`);
    expect(pagamentos.body.map((p: { status: string }) => p.status)).toEqual(['APROVADO']);
  });

  it('IDs acima do intervalo de inteiros respondem 422 no formato padrão (nunca 500)', async () => {
    esperarErro(await request(app()).get('/produtos/99999999999999999999'), 422);
    const cliente = await como('cliente');
    esperarErro(await cliente.get('/pedidos/99999999999999999999'), 422);
    esperarErro(await cliente.post('/pagamentos').send({ pedidoId: 1e20 }), 422);
    esperarErro(await cliente.post('/pedidos').send({ canalPedido: 'APP', unidadeId: 1e20, itens: [{ produtoId: 1, quantidade: 1 }] }), 422);
  });

  it('reserva expirada: pedido não pago é cancelado pelo SISTEMA e o estoque volta', async () => {
    const antes = await saldoEstoque(RECIFE, PRODUTO.caldoDeCana);
    const { id } = await criarPedido('cliente', { canalPedido: 'WEB', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.caldoDeCana, quantidade: 2 }] });
    expect(await saldoEstoque(RECIFE, PRODUTO.caldoDeCana)).toBe(antes - 2);

    // Simula um pedido parado há 2 horas.
    await prisma.pedido.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000) } });
    const r = await pedidoService.expirarReservas();
    expect(r.pedidosExpirados).toBeGreaterThanOrEqual(1);

    const pedido = await (await como('cliente')).get(`/pedidos/${id}`);
    expect(pedido.body.status).toBe('CANCELADO');
    expect(await saldoEstoque(RECIFE, PRODUTO.caldoDeCana)).toBe(antes);
    const historico = await (await como('cliente')).get(`/pedidos/${id}/historico`);
    expect(historico.body.at(-1)).toMatchObject({ statusNovo: 'CANCELADO', usuarioId: null });
  });

  it('anonimização cancela pedidos não pagos (devolve estoque) e recusa com pagamento PENDENTE', async () => {
    const titular = await novoCliente();
    const api = await como({ token: titular.token });
    const antes = await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne);
    const pedido = await api.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.tapiocaCarne, quantidade: 1 }] });
    expect(pedido.status).toBe(201);

    const outro = await api.post('/pedidos').send({ canalPedido: 'APP', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] });
    const pendente = await api.post('/pagamentos').send({ pedidoId: outro.body.id, simulacao: 'PENDENTE' });
    expect(pendente.status).toBe(201);
    esperarErro(await api.delete('/usuarios/me'), 409, 'PAGAMENTO_EM_PROCESSAMENTO');

    const corpo = JSON.stringify({ transacaoExternaId: pendente.body.pagamento.transacaoExternaId, status: 'RECUSADO' });
    await request(app()).post('/pagamentos/webhook').set('Content-Type', 'application/json').set('X-Webhook-Signature', assinar(corpo)).send(corpo);

    expect((await api.delete('/usuarios/me')).status).toBe(204);
    const admin = await como('admin');
    expect((await admin.get(`/pedidos/${pedido.body.id}`)).body.status).toBe('CANCELADO');
    expect((await admin.get(`/pedidos/${outro.body.id}`)).body.status).toBe('CANCELADO');
    expect(await saldoEstoque(RECIFE, PRODUTO.tapiocaCarne)).toBe(antes);
  });

  it('funcionário não pode resgatar pontos de um cliente (403) e o saldo não muda', async () => {
    const saldo = await saldoPontos('cliente');
    const res = await (await como('atendenteRecife'))
      .post('/pedidos')
      .send({ canalPedido: 'BALCAO', unidadeId: RECIFE, clienteId: 6, pontosResgatar: 100, itens: [{ produtoId: PRODUTO.baiaoDeDois, quantidade: 1 }] });
    esperarErro(res, 403, 'ACESSO_NEGADO');
    expect(await saldoPontos('cliente')).toBe(saldo);
  });

  it('mesma Idempotency-Key com corpo diferente responde 422 IDEMPOTENCY_KEY_CONFLITANTE', async () => {
    const cliente = await como('cliente');
    const chave = novaChave();
    const corpo = { canalPedido: 'TOTEM', unidadeId: RECIFE, itens: [{ produtoId: PRODUTO.sucoCaja, quantidade: 1 }] };
    expect((await cliente.post('/pedidos').set('Idempotency-Key', chave).send(corpo)).status).toBe(201);
    expect((await cliente.post('/pedidos').set('Idempotency-Key', chave).send(corpo)).status).toBe(200);
    esperarErro(await cliente.post('/pedidos').set('Idempotency-Key', chave).send({ ...corpo, canalPedido: 'APP' }), 422, 'IDEMPOTENCY_KEY_CONFLITANTE');
  });

  it('renovações simultâneas com o mesmo refresh token: só uma vence', async () => {
    const { refreshToken } = await novoCliente();
    const respostas = await Promise.all([0, 1, 2].map(() => request(app()).post('/auth/refresh').send({ refreshToken })));
    expect(respostas.filter((r) => r.status === 200)).toHaveLength(1);
    respostas.filter((r) => r.status !== 200).forEach((r) => esperarErro(r, 401));
  });
});
