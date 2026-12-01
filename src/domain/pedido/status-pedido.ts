import { ConflictError, ForbiddenError } from '../shared/errors';
import type { Perfil, StatusPedido } from '../shared/enums';

/**
 * Máquina de estados do pedido.
 *
 *  AGUARDANDO_PAGAMENTO --(pagamento aprovado)--> PAGO --> EM_PREPARO --> PRONTO --> ENTREGUE
 *        |   ^                                     |
 *        |   +--(nova tentativa)-- PAGAMENTO_RECUSADO
 *        +----------> CANCELADO <------------------+  (somente antes de entrar em preparo)
 *
 * Transições marcadas apenas com SISTEMA são feitas exclusivamente pelo fluxo de
 * pagamento (nunca manualmente via PATCH /pedidos/{id}/status).
 */
export type Ator = Perfil | 'SISTEMA';

const TRANSICOES: Record<StatusPedido, Partial<Record<StatusPedido, readonly Ator[]>>> = {
  AGUARDANDO_PAGAMENTO: {
    PAGO: ['SISTEMA'],
    PAGAMENTO_RECUSADO: ['SISTEMA'],
    CANCELADO: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN', 'SISTEMA'],
  },
  PAGAMENTO_RECUSADO: {
    PAGO: ['SISTEMA'],
    AGUARDANDO_PAGAMENTO: ['SISTEMA'],
    CANCELADO: ['CLIENTE', 'ATENDENTE', 'GERENTE', 'ADMIN', 'SISTEMA'],
  },
  PAGO: {
    EM_PREPARO: ['COZINHA', 'GERENTE', 'ADMIN'],
    CANCELADO: ['ATENDENTE', 'GERENTE', 'ADMIN'],
  },
  EM_PREPARO: {
    PRONTO: ['COZINHA', 'GERENTE', 'ADMIN'],
  },
  PRONTO: {
    ENTREGUE: ['ATENDENTE', 'GERENTE', 'ADMIN'],
  },
  ENTREGUE: {},
  CANCELADO: {},
};

export const STATUS_FINAIS: readonly StatusPedido[] = ['ENTREGUE', 'CANCELADO'];

/** Status que aceitam uma (nova) tentativa de pagamento. */
export const STATUS_PAGAVEIS: readonly StatusPedido[] = ['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO'];

export function transicoesPossiveis(atual: StatusPedido): StatusPedido[] {
  return Object.keys(TRANSICOES[atual]) as StatusPedido[];
}

/**
 * Valida se o ator pode levar o pedido de `atual` para `novo`.
 * - 409 TRANSICAO_STATUS_INVALIDA: a transição não existe no fluxo (ou é exclusiva do sistema).
 * - 403 ACESSO_NEGADO: a transição existe, mas o perfil não pode executá-la.
 */
export function validarTransicao(atual: StatusPedido, novo: StatusPedido, ator: Ator): void {
  const permitidos = TRANSICOES[atual][novo];
  if (!permitidos) {
    const possiveis = transicoesPossiveis(atual);
    throw new ConflictError(
      'TRANSICAO_STATUS_INVALIDA',
      `Não é possível alterar o pedido de ${atual} para ${novo}.`,
      [
        {
          field: 'status',
          issue: possiveis.length ? `Transições possíveis a partir de ${atual}: ${possiveis.join(', ')}` : 'Pedido em status final.',
        },
      ],
    );
  }
  if (!permitidos.includes(ator)) {
    if (permitidos.length === 1 && permitidos[0] === 'SISTEMA') {
      throw new ConflictError('TRANSICAO_STATUS_INVALIDA', `O status ${novo} é definido apenas pelo fluxo de pagamento.`, [
        { field: 'status', issue: 'Use POST /pagamentos para pagar o pedido.' },
      ]);
    }
    throw new ForbiddenError(`O perfil ${ator} não pode alterar o pedido de ${atual} para ${novo}.`);
  }
}
