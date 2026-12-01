"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const zod_1 = require("zod");
/** Mensagens de validação em português (padroniza os "issues" do JSON de erro). */
zod_1.z.setErrorMap((issue, ctx) => {
    switch (issue.code) {
        case zod_1.ZodIssueCode.invalid_type:
            if (issue.received === 'undefined')
                return { message: 'Campo obrigatório.' };
            return { message: `Tipo inválido: esperado ${issue.expected}, recebido ${issue.received}.` };
        case zod_1.ZodIssueCode.invalid_enum_value:
            return { message: `Valor inválido. Valores aceitos: ${issue.options.join(', ')}.` };
        case zod_1.ZodIssueCode.too_small:
            if (issue.type === 'string')
                return { message: `Deve ter no mínimo ${issue.minimum} caractere(s).` };
            if (issue.type === 'array')
                return { message: `Deve ter no mínimo ${issue.minimum} item(ns).` };
            return { message: `Deve ser ${issue.inclusive ? 'maior ou igual a' : 'maior que'} ${issue.minimum}.` };
        case zod_1.ZodIssueCode.too_big:
            if (issue.type === 'string')
                return { message: `Deve ter no máximo ${issue.maximum} caractere(s).` };
            if (issue.type === 'array')
                return { message: `Deve ter no máximo ${issue.maximum} item(ns).` };
            return { message: `Deve ser ${issue.inclusive ? 'menor ou igual a' : 'menor que'} ${issue.maximum}.` };
        case zod_1.ZodIssueCode.invalid_string:
            return { message: 'Formato inválido.' };
        case zod_1.ZodIssueCode.invalid_date:
            return { message: 'Data inválida.' };
        case zod_1.ZodIssueCode.unrecognized_keys:
            return { message: `Campos não permitidos: ${issue.keys.join(', ')}.` };
        default:
            return { message: ctx.defaultError };
    }
});
//# sourceMappingURL=zod-pt-br.js.map