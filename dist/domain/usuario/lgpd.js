"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mascararEmail = mascararEmail;
exports.mascararTelefone = mascararTelefone;
exports.dadosAnonimizados = dadosAnonimizados;
/**
 * Utilitários de privacidade (LGPD): minimização e mascaramento de dados pessoais
 * em respostas e logs, e geração dos dados que substituem os originais na anonimização.
 */
function mascararEmail(email) {
    const [local, dominio] = email.split('@');
    if (!dominio)
        return '***';
    const visivel = local.slice(0, Math.min(2, local.length));
    return `${visivel}${'*'.repeat(Math.max(3, local.length - visivel.length))}@${dominio}`;
}
function mascararTelefone(telefone) {
    if (!telefone)
        return null;
    const digitos = telefone.replace(/\D/g, '');
    return digitos.length <= 4 ? '****' : `${'*'.repeat(digitos.length - 4)}${digitos.slice(-4)}`;
}
function dadosAnonimizados(id) {
    return {
        nome: 'Titular anonimizado',
        email: `anonimizado-${id}@anonimizado.local`,
        telefone: null,
    };
}
//# sourceMappingURL=lgpd.js.map