/**
 * Cálculo dos valores do pedido (em centavos):
 *   subtotal = soma(precoUnitario x quantidade)
 *   total    = subtotal - descontoPromocao - descontoPontos   (nunca negativo)
 */
export interface ItemCalculado {
  produtoId: number;
  quantidade: number;
  precoUnitarioCents: number;
  subtotalCents: number;
}

export function calcularItem(produtoId: number, quantidade: number, precoUnitarioCents: number): ItemCalculado {
  return { produtoId, quantidade, precoUnitarioCents, subtotalCents: precoUnitarioCents * quantidade };
}

export function somarSubtotal(itens: ItemCalculado[]): number {
  return itens.reduce((acc, i) => acc + i.subtotalCents, 0);
}

export function calcularTotal(subtotalCents: number, descontoPromocaoCents: number, descontoPontosCents: number): number {
  return Math.max(0, subtotalCents - descontoPromocaoCents - descontoPontosCents);
}

/** Itens repetidos para o mesmo produto são consolidados em uma única linha (preserva a ordem). */
export function consolidarItens(itens: { produtoId: number; quantidade: number }[]) {
  const mapa = new Map<number, number>();
  for (const item of itens) mapa.set(item.produtoId, (mapa.get(item.produtoId) ?? 0) + item.quantidade);
  return [...mapa.entries()].map(([produtoId, quantidade]) => ({ produtoId, quantidade }));
}
