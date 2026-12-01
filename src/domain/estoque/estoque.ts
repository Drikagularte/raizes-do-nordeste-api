import { ConflictError } from '../shared/errors';

/**
 * Regra de estoque por unidade: o saldo nunca pode ficar negativo.
 * Uma venda (ou saída manual) só é aceita se houver quantidade disponível.
 */
export function garantirDisponibilidade(disponivel: number, solicitado: number, field: string): void {
  if (solicitado > disponivel) {
    throw new ConflictError('ESTOQUE_INSUFICIENTE', 'Não há quantidade suficiente para um ou mais itens.', [
      { field, issue: `Disponível: ${disponivel}` },
    ]);
  }
}
