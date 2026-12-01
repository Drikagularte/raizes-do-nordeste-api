import { ConflictError, ValidationError } from '../shared/errors';

/**
 * Programa de fidelidade "Raízes+":
 *  - ACÚMULO: 1 ponto para cada R$ 1,00 do total pago (arredondado para baixo),
 *    creditado somente quando o pagamento é APROVADO e o cliente consentiu (LGPD).
 *  - RESGATE: 1 ponto = R$ 0,10 de desconto; mínimo de 100 pontos por resgate;
 *    o desconto por pontos não pode passar de 50% do valor após a promoção.
 *  - Cancelamento devolve os pontos resgatados e retira os pontos acumulados no pedido.
 */
export const FIDELIDADE = {
  PONTOS_POR_REAL: 1,
  CENTAVOS_POR_PONTO: 10,
  RESGATE_MINIMO: 100,
  PERCENTUAL_MAXIMO_RESGATE: 50,
  VERSAO_TERMO: 'fidelidade-v1.0',
} as const;

export function calcularPontosGanhos(totalPagoCents: number): number {
  return Math.floor(totalPagoCents / 100) * FIDELIDADE.PONTOS_POR_REAL;
}

export interface ResgateInput {
  pontos: number;
  saldo: number;
  consentimento: boolean;
  /** Valor do pedido após o desconto de promoção (centavos). */
  valorBaseCents: number;
}

/** Retorna o desconto (centavos) correspondente aos pontos resgatados. */
export function calcularDescontoResgate({ pontos, saldo, consentimento, valorBaseCents }: ResgateInput): number {
  if (pontos === 0) return 0;
  if (!consentimento) {
    throw new ConflictError(
      'FIDELIDADE_SEM_CONSENTIMENTO',
      'O cliente precisa aceitar o programa de fidelidade antes de resgatar pontos.',
      [{ field: 'pontosResgatar', issue: 'Consentimento FIDELIDADE não concedido.' }],
    );
  }
  if (pontos < FIDELIDADE.RESGATE_MINIMO) {
    throw new ValidationError('Resgate abaixo do mínimo.', [
      { field: 'pontosResgatar', issue: `Mínimo de ${FIDELIDADE.RESGATE_MINIMO} pontos por resgate.` },
    ]);
  }
  if (pontos > saldo) {
    throw new ConflictError('SALDO_PONTOS_INSUFICIENTE', 'Saldo de pontos insuficiente para o resgate.', [
      { field: 'pontosResgatar', issue: `Saldo disponível: ${saldo}` },
    ]);
  }
  const desconto = pontos * FIDELIDADE.CENTAVOS_POR_PONTO;
  const maximo = Math.floor((valorBaseCents * FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE) / 100);
  if (desconto > maximo) {
    throw new ValidationError('Resgate acima do limite permitido.', [
      {
        field: 'pontosResgatar',
        issue: `O resgate cobre no máximo ${FIDELIDADE.PERCENTUAL_MAXIMO_RESGATE}% do pedido (até ${Math.floor(
          maximo / FIDELIDADE.CENTAVOS_POR_PONTO,
        )} pontos).`,
      },
    ]);
  }
  return desconto;
}
