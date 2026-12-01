import { describe, expect, it, vi } from 'vitest';
import { GatewayTransientError, type PaymentGateway, type RespostaGateway, type SolicitacaoPagamento } from '../../src/application/ports/payment-gateway';
import { MockPaymentGateway } from '../../src/infrastructure/payment/mock-payment-gateway';
import { ResilientPaymentGateway } from '../../src/infrastructure/payment/resilient-payment-gateway';

let seq = 0;
const solicitacao = (extra: Partial<SolicitacaoPagamento> = {}): SolicitacaoPagamento => ({
  pagamentoId: 1,
  pedidoId: 1,
  valorCents: 1000,
  formaPagamento: 'MOCK',
  idempotencyKey: `chave-teste-${++seq}`,
  ...extra,
});

const aprovado: RespostaGateway = { transacaoId: 'tx_1', status: 'APROVADO', codigoRetorno: '00', mensagem: 'ok', processadoEm: new Date().toISOString() };

describe('MockPaymentGateway (cada simulação)', () => {
  const gw = new MockPaymentGateway(0);

  it('APROVADO é o padrão', async () => {
    const r = await gw.autorizar(solicitacao());
    expect(r.status).toBe('APROVADO');
    expect(r.codigoRetorno).toBe('00');
    expect(r.transacaoId).toMatch(/^mock_/);
    expect(Number.isNaN(Date.parse(r.processadoEm))).toBe(false);
  });

  it('APROVADO explícito', async () => {
    await expect(gw.autorizar(solicitacao({ simulacao: 'APROVADO' }))).resolves.toMatchObject({ status: 'APROVADO', codigoRetorno: '00' });
  });

  it('RECUSADO devolve código de negócio 51', async () => {
    const r = await gw.autorizar(solicitacao({ simulacao: 'RECUSADO' }));
    expect(r).toMatchObject({ status: 'RECUSADO', codigoRetorno: '51' });
  });

  it('PENDENTE devolve código 10 (confirmação via webhook)', async () => {
    const r = await gw.autorizar(solicitacao({ simulacao: 'PENDENTE' }));
    expect(r).toMatchObject({ status: 'PENDENTE', codigoRetorno: '10' });
  });

  it('INDISPONIVEL sempre lança GatewayTransientError', async () => {
    const s = solicitacao({ simulacao: 'INDISPONIVEL' });
    await expect(gw.autorizar(s)).rejects.toBeInstanceOf(GatewayTransientError);
    await expect(gw.autorizar(s)).rejects.toBeInstanceOf(GatewayTransientError);
  });

  it('INSTAVEL falha na 1ª chamada e aprova na 2ª com a mesma chave', async () => {
    const s = solicitacao({ simulacao: 'INSTAVEL' });
    await expect(gw.autorizar(s)).rejects.toBeInstanceOf(GatewayTransientError);
    await expect(gw.autorizar(s)).resolves.toMatchObject({ status: 'APROVADO' });
  });

  it('respeita a latência configurada', async () => {
    const lento = new MockPaymentGateway(30);
    const inicio = Date.now();
    await lento.autorizar(solicitacao());
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(25);
  });
});

describe('ResilientPaymentGateway (timeout + retry)', () => {
  it('repassa a resposta e informa tentativasGateway = 1', async () => {
    const inner: PaymentGateway = { autorizar: vi.fn().mockResolvedValue(aprovado) };
    const r = await new ResilientPaymentGateway(inner, 1000, 2, 1).autorizar(solicitacao());
    expect(r).toEqual({ ...aprovado, tentativasGateway: 1 });
    expect(inner.autorizar).toHaveBeenCalledTimes(1);
  });

  it('faz retry em GatewayTransientError reenviando a mesma idempotencyKey', async () => {
    const autorizar = vi
      .fn<PaymentGateway['autorizar']>()
      .mockRejectedValueOnce(new GatewayTransientError('falha 1'))
      .mockRejectedValueOnce(new GatewayTransientError('falha 2'))
      .mockResolvedValue(aprovado);
    const s = solicitacao();
    const r = await new ResilientPaymentGateway({ autorizar }, 1000, 2, 1).autorizar(s);
    expect(r.tentativasGateway).toBe(3);
    expect(autorizar).toHaveBeenCalledTimes(3);
    for (const chamada of autorizar.mock.calls) expect(chamada[0].idempotencyKey).toBe(s.idempotencyKey);
  });

  it('esgota as tentativas e lança GatewayTransientError com o total de tentativas', async () => {
    const autorizar = vi.fn<PaymentGateway['autorizar']>().mockRejectedValue(new GatewayTransientError('fora do ar'));
    const erro = await new ResilientPaymentGateway({ autorizar }, 1000, 2, 1).autorizar(solicitacao()).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(GatewayTransientError);
    expect((erro as GatewayTransientError).tentativas).toBe(3);
    expect((erro as Error).message).toBe('fora do ar');
    expect(autorizar).toHaveBeenCalledTimes(3);
  });

  it('NÃO faz retry em erro não transitório', async () => {
    const autorizar = vi.fn<PaymentGateway['autorizar']>().mockRejectedValue(new TypeError('bug de integração'));
    await expect(new ResilientPaymentGateway({ autorizar }, 1000, 3, 1).autorizar(solicitacao())).rejects.toBeInstanceOf(TypeError);
    expect(autorizar).toHaveBeenCalledTimes(1);
  });

  it('aplica timeout por chamada (provedor que não responde)', async () => {
    const autorizar = vi.fn<PaymentGateway['autorizar']>(() => new Promise<RespostaGateway>(() => {}));
    const erro = await new ResilientPaymentGateway({ autorizar }, 30, 1, 1).autorizar(solicitacao()).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(GatewayTransientError);
    expect((erro as Error).message).toContain('Tempo limite de 30 ms');
    expect((erro as GatewayTransientError).tentativas).toBe(2);
    expect(autorizar).toHaveBeenCalledTimes(2);
  });

  it('timeout seguido de resposta rápida: aprova na 2ª tentativa', async () => {
    const autorizar = vi
      .fn<PaymentGateway['autorizar']>()
      .mockImplementationOnce(() => new Promise<RespostaGateway>((r) => setTimeout(() => r(aprovado), 200)))
      .mockResolvedValue(aprovado);
    const r = await new ResilientPaymentGateway({ autorizar }, 30, 2, 1).autorizar(solicitacao());
    expect(r.tentativasGateway).toBe(2);
  });

  it('com o mock: INSTAVEL aprova após retry; INDISPONIVEL esgota as tentativas', async () => {
    const gw = new ResilientPaymentGateway(new MockPaymentGateway(0), 1000, 2, 1);
    await expect(gw.autorizar(solicitacao({ simulacao: 'INSTAVEL' }))).resolves.toMatchObject({ status: 'APROVADO', tentativasGateway: 2 });
    await expect(gw.autorizar(solicitacao({ simulacao: 'INDISPONIVEL' }))).rejects.toMatchObject({ tentativas: 3 });
  });
});
