import { z, ZodIssueCode } from 'zod';

/** Mensagens de validação em português (padroniza os "issues" do JSON de erro). */
z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === 'undefined') return { message: 'Campo obrigatório.' };
      return { message: `Tipo inválido: esperado ${issue.expected}, recebido ${issue.received}.` };
    case ZodIssueCode.invalid_enum_value:
      return { message: `Valor inválido. Valores aceitos: ${issue.options.join(', ')}.` };
    case ZodIssueCode.too_small:
      if (issue.type === 'string') return { message: `Deve ter no mínimo ${issue.minimum} caractere(s).` };
      if (issue.type === 'array') return { message: `Deve ter no mínimo ${issue.minimum} item(ns).` };
      return { message: `Deve ser ${issue.inclusive ? 'maior ou igual a' : 'maior que'} ${issue.minimum}.` };
    case ZodIssueCode.too_big:
      if (issue.type === 'string') return { message: `Deve ter no máximo ${issue.maximum} caractere(s).` };
      if (issue.type === 'array') return { message: `Deve ter no máximo ${issue.maximum} item(ns).` };
      return { message: `Deve ser ${issue.inclusive ? 'menor ou igual a' : 'menor que'} ${issue.maximum}.` };
    case ZodIssueCode.invalid_string:
      return { message: 'Formato inválido.' };
    case ZodIssueCode.invalid_date:
      return { message: 'Data inválida.' };
    case ZodIssueCode.unrecognized_keys:
      return { message: `Campos não permitidos: ${issue.keys.join(', ')}.` };
    default:
      return { message: ctx.defaultError };
  }
});
