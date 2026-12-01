/**
 * Utilitários de privacidade (LGPD): minimização e mascaramento de dados pessoais
 * em respostas e logs, e geração dos dados que substituem os originais na anonimização.
 */
export function mascararEmail(email: string): string {
  const [local, dominio] = email.split('@');
  if (!dominio) return '***';
  const visivel = local.slice(0, Math.min(2, local.length));
  return `${visivel}${'*'.repeat(Math.max(3, local.length - visivel.length))}@${dominio}`;
}

export function mascararTelefone(telefone: string | null | undefined): string | null {
  if (!telefone) return null;
  const digitos = telefone.replace(/\D/g, '');
  return digitos.length <= 4 ? '****' : `${'*'.repeat(digitos.length - 4)}${digitos.slice(-4)}`;
}

export function dadosAnonimizados(id: number) {
  return {
    nome: 'Titular anonimizado',
    email: `anonimizado-${id}@anonimizado.local`,
    telefone: null,
  };
}
