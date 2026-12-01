import { describe, expect, it } from 'vitest';
import { type ContextoPedido, calcularDescontoPromocao, type PromocaoRegra } from '../../src/domain/promocao/promocao';
import { ValidationError } from '../../src/domain/shared/errors';

const base: PromocaoRegra = {
  codigo: 'TESTE',
  tipoDesconto: 'PERCENTUAL',
  valor: 10,
  valorMinimoPedidoCents: 0,
  unidadeId: null,
  canalPedido: null,
  inicio: new Date('2026-01-01T00:00:00Z'),
  fim: new Date('2026-12-31T23:59:59Z'),
  ativa: true,
};
const ctx: ContextoPedido = { unidadeId: 1, canalPedido: 'APP', subtotalCents: 5000, agora: new Date('2026-06-15T12:00:00Z') };

/** Executa a regra esperando PROMOCAO_INVALIDA e devolve o texto do detalhe. */
function issue(promo: Partial<PromocaoRegra>, c: Partial<ContextoPedido> = {}): string {
  let erro: unknown;
  try {
    calcularDescontoPromocao({ ...base, ...promo }, { ...ctx, ...c });
  } catch (e) {
    erro = e;
  }
  expect(erro).toBeInstanceOf(ValidationError);
  const err = erro as ValidationError;
  expect(err.status).toBe(422);
  expect(err.code).toBe('PROMOCAO_INVALIDA');
  expect(err.details[0].field).toBe('codigoPromocao');
  return err.details[0].issue;
}

describe('Promoções (calcularDescontoPromocao)', () => {
  it('PERCENTUAL aplica % sobre o subtotal (arredonda para baixo)', () => {
    expect(calcularDescontoPromocao(base, ctx)).toBe(500);
    expect(calcularDescontoPromocao({ ...base, valor: 15 }, { ...ctx, subtotalCents: 999 })).toBe(149);
  });

  it('VALOR_FIXO abate o valor em reais', () => {
    expect(calcularDescontoPromocao({ ...base, tipoDesconto: 'VALOR_FIXO', valor: 5 }, ctx)).toBe(500);
    expect(calcularDescontoPromocao({ ...base, tipoDesconto: 'VALOR_FIXO', valor: 2.5 }, ctx)).toBe(250);
  });

  it('o desconto nunca ultrapassa o subtotal', () => {
    expect(calcularDescontoPromocao({ ...base, tipoDesconto: 'VALOR_FIXO', valor: 100 }, ctx)).toBe(5000);
    expect(calcularDescontoPromocao({ ...base, valor: 150 }, ctx)).toBe(5000);
  });

  it('exige o valor mínimo do pedido', () => {
    expect(issue({ valorMinimoPedidoCents: 6000 })).toContain('Valor mínimo do pedido: R$ 60.00');
    expect(calcularDescontoPromocao({ ...base, valorMinimoPedidoCents: 5000 }, ctx)).toBe(500);
  });

  it('respeita restrição de canal', () => {
    expect(issue({ canalPedido: 'TOTEM' })).toContain('canal TOTEM');
    expect(calcularDescontoPromocao({ ...base, canalPedido: 'APP' }, ctx)).toBe(500);
  });

  it('respeita restrição de unidade', () => {
    expect(issue({ unidadeId: 2 })).toContain('unidade');
    expect(calcularDescontoPromocao({ ...base, unidadeId: 1 }, ctx)).toBe(500);
  });

  it('rejeita promoção expirada ou ainda não iniciada', () => {
    expect(issue({ fim: new Date('2026-01-31T00:00:00Z') })).toContain('vigência');
    expect(issue({ inicio: new Date('2026-07-01T00:00:00Z') })).toContain('vigência');
  });

  it('rejeita promoção inativa', () => {
    expect(issue({ ativa: false })).toBe('Promoção inativa.');
  });
});
