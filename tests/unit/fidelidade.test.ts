import { describe, expect, it } from 'vitest';
import { calcularDescontoResgate, calcularPontosGanhos, FIDELIDADE, type ResgateInput } from '../../src/domain/fidelidade/fidelidade';
import { AppError, ConflictError, ValidationError } from '../../src/domain/shared/errors';

const base: ResgateInput = { pontos: 100, saldo: 500, consentimento: true, valorBaseCents: 5000 };

function erro(input: Partial<ResgateInput>): AppError {
  let capturado: unknown;
  try {
    calcularDescontoResgate({ ...base, ...input });
  } catch (e) {
    capturado = e;
  }
  expect(capturado).toBeInstanceOf(AppError);
  expect((capturado as AppError).details[0].field).toBe('pontosResgatar');
  return capturado as AppError;
}

describe('Programa de fidelidade', () => {
  it('ganha 1 ponto por real pago, arredondado para baixo', () => {
    expect(calcularPontosGanhos(4480)).toBe(44);
    expect(calcularPontosGanhos(99)).toBe(0);
    expect(calcularPontosGanhos(10000)).toBe(100);
  });

  it('resgate: 1 ponto = R$ 0,10', () => {
    expect(calcularDescontoResgate(base)).toBe(1000);
    expect(calcularDescontoResgate({ ...base, pontos: 250 })).toBe(2500);
  });

  it('resgate de 0 pontos não exige consentimento nem saldo', () => {
    expect(calcularDescontoResgate({ pontos: 0, saldo: 0, consentimento: false, valorBaseCents: 0 })).toBe(0);
  });

  it('exige consentimento (409 FIDELIDADE_SEM_CONSENTIMENTO)', () => {
    const e = erro({ consentimento: false });
    expect(e).toBeInstanceOf(ConflictError);
    expect(e.code).toBe('FIDELIDADE_SEM_CONSENTIMENTO');
  });

  it(`exige o mínimo de ${FIDELIDADE.RESGATE_MINIMO} pontos (422)`, () => {
    const e = erro({ pontos: 99 });
    expect(e).toBeInstanceOf(ValidationError);
    expect(e.status).toBe(422);
  });

  it('exige saldo suficiente (409 SALDO_PONTOS_INSUFICIENTE)', () => {
    const e = erro({ pontos: 600 });
    expect(e.status).toBe(409);
    expect(e.code).toBe('SALDO_PONTOS_INSUFICIENTE');
  });

  it('limita o desconto a 50% do valor após a promoção', () => {
    expect(calcularDescontoResgate({ ...base, pontos: 250, valorBaseCents: 5000 })).toBe(2500);
    const e = erro({ pontos: 251, saldo: 1000, valorBaseCents: 5000 });
    expect(e).toBeInstanceOf(ValidationError);
    expect(e.details[0].issue).toContain('até 250 pontos');
  });
});
