/**
 * 애플리케이션 오류
 * - 모든 오류는 `{ error: { code, message, details } }` 봉투로 변환된다.
 */

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;

  constructor(statusCode: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function validationError(message: string, details: unknown): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, details);
}

export function notFound(code: string, message: string, details: unknown = null): AppError {
  return new AppError(404, code, message, details);
}

export function conflict(code: string, message: string, details: unknown = null): AppError {
  return new AppError(409, code, message, details);
}

export function unprocessable(code: string, message: string, details: unknown = null): AppError {
  return new AppError(422, code, message, details);
}
