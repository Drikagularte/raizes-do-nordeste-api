"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GatewayError = exports.ConflictError = exports.NotFoundError = exports.ForbiddenError = exports.UnauthorizedError = exports.ValidationError = exports.AppError = void 0;
class AppError extends Error {
    status;
    code;
    details;
    constructor(status, code, message, details = []) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
        this.name = new.target.name;
    }
}
exports.AppError = AppError;
class ValidationError extends AppError {
    constructor(message = 'Um ou mais campos são inválidos.', details = [], code = 'VALIDACAO_FALHOU') {
        super(422, code, message, details);
    }
}
exports.ValidationError = ValidationError;
class UnauthorizedError extends AppError {
    constructor(message = 'Autenticação necessária.', code = 'NAO_AUTENTICADO') {
        super(401, code, message);
    }
}
exports.UnauthorizedError = UnauthorizedError;
class ForbiddenError extends AppError {
    constructor(message = 'Seu perfil não tem permissão para esta operação.', code = 'ACESSO_NEGADO') {
        super(403, code, message);
    }
}
exports.ForbiddenError = ForbiddenError;
class NotFoundError extends AppError {
    constructor(code, message, details = []) {
        super(404, code, message, details);
    }
}
exports.NotFoundError = NotFoundError;
class ConflictError extends AppError {
    constructor(code, message, details = []) {
        super(409, code, message, details);
    }
}
exports.ConflictError = ConflictError;
class GatewayError extends AppError {
    constructor(code, message, details = []) {
        super(502, code, message, details);
    }
}
exports.GatewayError = GatewayError;
//# sourceMappingURL=errors.js.map