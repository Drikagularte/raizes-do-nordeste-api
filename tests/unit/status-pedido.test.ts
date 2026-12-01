import { describe, expect, it } from 'vitest';
import { STATUS_PAGAVEIS, transicoesPossiveis, validarTransicao } from '../../src/domain/pedido/status-pedido';
import { ConflictError, ForbiddenError } from '../../src/domain/shared/errors';

function erroDe(fn: () => void): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error('era esperado um erro');
}

describe('Máquina de estados do pedido (validarTransicao)', () => {
  it.each([
    ['PAGO', 'EM_PREPARO', 'COZINHA'],
    ['PAGO', 'EM_PREPARO', 'GERENTE'],
    ['EM_PREPARO', 'PRONTO', 'COZINHA'],
    ['EM_PREPARO', 'PRONTO', 'ADMIN'],
    ['PRONTO', 'ENTREGUE', 'ATENDENTE'],
    ['AGUARDANDO_PAGAMENTO', 'CANCELADO', 'CLIENTE'],
    ['PAGAMENTO_RECUSADO', 'CANCELADO', 'CLIENTE'],
    ['PAGO', 'CANCELADO', 'ATENDENTE'],
    ['AGUARDANDO_PAGAMENTO', 'PAGO', 'SISTEMA'],
    ['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO', 'SISTEMA'],
    ['PAGAMENTO_RECUSADO', 'PAGO', 'SISTEMA'],
    ['PAGAMENTO_RECUSADO', 'AGUARDANDO_PAGAMENTO', 'SISTEMA'],
  ] as const)('permite %s -> %s por %s', (de, para, ator) => {
    expect(() => validarTransicao(de, para, ator)).not.toThrow();
  });

  it.each([
    ['AGUARDANDO_PAGAMENTO', 'EM_PREPARO'],
    ['AGUARDANDO_PAGAMENTO', 'ENTREGUE'],
    ['PAGO', 'PRONTO'],
    ['EM_PREPARO', 'CANCELADO'],
    ['PRONTO', 'EM_PREPARO'],
    ['ENTREGUE', 'CANCELADO'],
    ['CANCELADO', 'AGUARDANDO_PAGAMENTO'],
  ] as const)('rejeita %s -> %s com 409 TRANSICAO_STATUS_INVALIDA', (de, para) => {
    const e = erroDe(() => validarTransicao(de, para, 'ADMIN'));
    expect(e).toBeInstanceOf(ConflictError);
    expect((e as ConflictError).status).toBe(409);
    expect((e as ConflictError).code).toBe('TRANSICAO_STATUS_INVALIDA');
    expect((e as ConflictError).details[0].field).toBe('status');
  });

  it('informa que o pedido está em status final', () => {
    const e = erroDe(() => validarTransicao('ENTREGUE', 'PRONTO', 'ADMIN')) as ConflictError;
    expect(e.details[0].issue).toBe('Pedido em status final.');
  });

  it.each([
    ['PRONTO', 'ENTREGUE', 'COZINHA'],
    ['PAGO', 'EM_PREPARO', 'ATENDENTE'],
    ['PAGO', 'EM_PREPARO', 'CLIENTE'],
    ['PAGO', 'CANCELADO', 'CLIENTE'],
    ['AGUARDANDO_PAGAMENTO', 'CANCELADO', 'COZINHA'],
  ] as const)('perfil errado: %s -> %s por %s gera 403', (de, para, ator) => {
    const e = erroDe(() => validarTransicao(de, para, ator));
    expect(e).toBeInstanceOf(ForbiddenError);
    expect((e as ForbiddenError).status).toBe(403);
    expect((e as ForbiddenError).code).toBe('ACESSO_NEGADO');
  });

  it.each(['ADMIN', 'GERENTE', 'ATENDENTE', 'CLIENTE'] as const)('PAGO só pode ser definido pelo SISTEMA (%s recebe 409)', (ator) => {
    const e = erroDe(() => validarTransicao('AGUARDANDO_PAGAMENTO', 'PAGO', ator)) as ConflictError;
    expect(e).toBeInstanceOf(ConflictError);
    expect(e.code).toBe('TRANSICAO_STATUS_INVALIDA');
    expect(e.message).toContain('fluxo de pagamento');
  });

  it('lista as transições possíveis e os status pagáveis', () => {
    expect(transicoesPossiveis('PAGO').sort()).toEqual(['CANCELADO', 'EM_PREPARO']);
    expect(transicoesPossiveis('ENTREGUE')).toEqual([]);
    expect(STATUS_PAGAVEIS).toEqual(['AGUARDANDO_PAGAMENTO', 'PAGAMENTO_RECUSADO']);
  });
});
