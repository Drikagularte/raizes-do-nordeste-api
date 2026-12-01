/**
 * Erros de domínio/aplicação. Cada erro carrega um código estável (contrato da API),
 * o status HTTP correspondente e detalhes opcionais por campo.
 * A camada API converte qualquer AppError no JSON de erro padronizado.
 */
export interface ErrorDetail {
  field: string;
  issue: string;
}

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: ErrorDetail[] = [],
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Um ou mais campos são inválidos.', details: ErrorDetail[] = [], code = 'VALIDACAO_FALHOU') {
    super(422, code, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Autenticação necessária.', code = 'NAO_AUTENTICADO') {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Seu perfil não tem permissão para esta operação.', code = 'ACESSO_NEGADO') {
    super(403, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor(code: string, message: string, details: ErrorDetail[] = []) {
    super(404, code, message, details);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string, details: ErrorDetail[] = []) {
    super(409, code, message, details);
  }
}

export class GatewayError extends AppError {
  constructor(code: string, message: string, details: ErrorDetail[] = []) {
    super(502, code, message, details);
  }
}
