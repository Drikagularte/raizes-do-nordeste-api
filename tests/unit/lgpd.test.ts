import { describe, expect, it } from 'vitest';
import { dadosAnonimizados, mascararEmail, mascararTelefone } from '../../src/domain/usuario/lgpd';

describe('LGPD - mascaramento e anonimização', () => {
  it('mascara e-mail mantendo 2 caracteres e o domínio', () => {
    expect(mascararEmail('cliente@raizes.com')).toBe('cl*****@raizes.com');
    expect(mascararEmail('ab@x.com')).toBe('ab***@x.com');
    expect(mascararEmail('a@x.com')).toBe('a***@x.com');
    expect(mascararEmail('sem-arroba')).toBe('***');
  });

  it('mascara telefone mostrando apenas os 4 últimos dígitos', () => {
    expect(mascararTelefone('81999990000')).toBe('*******0000');
    expect(mascararTelefone('(81) 9999-1234')).toBe('******1234');
    expect(mascararTelefone('123')).toBe('****');
    expect(mascararTelefone(null)).toBeNull();
    expect(mascararTelefone(undefined)).toBeNull();
    expect(mascararTelefone('')).toBeNull();
  });

  it('gera dados anônimos sem informação do titular', () => {
    expect(dadosAnonimizados(42)).toEqual({ nome: 'Titular anonimizado', email: 'anonimizado-42@anonimizado.local', telefone: null });
  });
});
