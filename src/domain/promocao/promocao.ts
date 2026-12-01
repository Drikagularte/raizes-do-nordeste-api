import type { CanalPedido, TipoDesconto } from '../shared/enums';
import { ValidationError } from '../shared/errors';

/**
 * Regras de promoção/campanha:
 *  - a promoção precisa estar ativa e dentro do período de vigência;
 *  - pode ser restrita a uma unidade e/ou a um canal de pedido;
 *  - exige valor mínimo de pedido (subtotal);
 *  - PERCENTUAL aplica % sobre o subtotal; VALOR_FIXO abate um valor em reais;
 *  - o desconto nunca ultrapassa o subtotal.
 */
export interface PromocaoRegra {
  codigo: string;
  tipoDesconto: TipoDesconto;
  /** PERCENTUAL: percentual (ex.: 10 = 10%). VALOR_FIXO: valor em reais. */
  valor: number;
  valorMinimoPedidoCents: number;
  unidadeId: number | null;
  canalPedido: CanalPedido | null;
  inicio: Date;
  fim: Date;
  ativa: boolean;
}

export interface ContextoPedido {
  unidadeId: number;
  canalPedido: CanalPedido;
  subtotalCents: number;
  agora: Date;
}

export function calcularDescontoPromocao(promo: PromocaoRegra, ctx: ContextoPedido): number {
  const invalida = (issue: string) =>
    new ValidationError('Promoção não aplicável a este pedido.', [{ field: 'codigoPromocao', issue }], 'PROMOCAO_INVALIDA');

  if (!promo.ativa) throw invalida('Promoção inativa.');
  if (ctx.agora < promo.inicio || ctx.agora > promo.fim) throw invalida('Promoção fora do período de vigência.');
  if (promo.unidadeId !== null && promo.unidadeId !== ctx.unidadeId) throw invalida('Promoção não válida para esta unidade.');
  if (promo.canalPedido !== null && promo.canalPedido !== ctx.canalPedido) {
    throw invalida(`Promoção válida apenas para o canal ${promo.canalPedido}.`);
  }
  if (ctx.subtotalCents < promo.valorMinimoPedidoCents) {
    throw invalida(`Valor mínimo do pedido: R$ ${(promo.valorMinimoPedidoCents / 100).toFixed(2)}.`);
  }

  const desconto =
    promo.tipoDesconto === 'PERCENTUAL'
      ? Math.floor((ctx.subtotalCents * promo.valor) / 100)
      : Math.round(promo.valor * 100);
  return Math.min(desconto, ctx.subtotalCents);
}
