import { describe, expect, it } from 'vitest';
import { garantirDisponibilidade } from '../../src/domain/estoque/estoque';
import { calcularItem, calcularTotal, consolidarItens, somarSubtotal } from '../../src/domain/pedido/calculo-pedido';
import { ConflictError } from '../../src/domain/shared/errors';
import { toCents, toReais } from '../../src/domain/shared/money';

describe('Cálculo do pedido', () => {
  it('consolida itens repetidos preservando a ordem de entrada', () => {
    expect(
      consolidarItens([
        { produtoId: 3, quantidade: 1 },
        { produtoId: 1, quantidade: 2 },
        { produtoId: 3, quantidade: 4 },
      ]),
    ).toEqual([
      { produtoId: 3, quantidade: 5 },
      { produtoId: 1, quantidade: 2 },
    ]);
  });

  it('calcula subtotal do item e do pedido em centavos', () => {
    const itens = [calcularItem(1, 2, 2490), calcularItem(6, 1, 990)];
    expect(itens[0]).toEqual({ produtoId: 1, quantidade: 2, precoUnitarioCents: 2490, subtotalCents: 4980 });
    expect(somarSubtotal(itens)).toBe(5970);
    expect(somarSubtotal([])).toBe(0);
  });

  it('total = subtotal - desconto de promoção - desconto de pontos', () => {
    expect(calcularTotal(5970, 500, 1000)).toBe(4470);
  });

  it('total nunca é negativo', () => {
    expect(calcularTotal(1000, 800, 900)).toBe(0);
    expect(calcularTotal(0, 100, 0)).toBe(0);
  });

  it('converte reais <-> centavos sem erro de ponto flutuante', () => {
    expect(toCents(24.9)).toBe(2490);
    expect(toCents('0.1')).toBe(10);
    expect(toCents({ toString: () => '19.99' })).toBe(1999);
    expect(toReais(4480)).toBe(44.8);
  });

  it('estoque: aceita quando há saldo e rejeita com 409 quando falta', () => {
    expect(() => garantirDisponibilidade(5, 5, 'x')).not.toThrow();
    let erro: unknown;
    try {
      garantirDisponibilidade(2, 3, 'itens[0].quantidade');
    } catch (e) {
      erro = e;
    }
    expect(erro).toBeInstanceOf(ConflictError);
    expect((erro as ConflictError).code).toBe('ESTOQUE_INSUFICIENTE');
    expect((erro as ConflictError).details).toEqual([{ field: 'itens[0].quantidade', issue: 'Disponível: 2' }]);
  });
});
