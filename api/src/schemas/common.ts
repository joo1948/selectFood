/**
 * 공통 검증 스키마 · 요청 파싱 헬퍼
 * - 검증 실패는 400 VALIDATION_ERROR + `{ issues: [{ path, message, code }] }` 로 응답한다.
 */

import type { ZodType } from 'zod';
import { z } from 'zod';
import { isValidDateString } from '../lib/date.js';
import { AppError } from '../lib/errors.js';
import { SUPPORTED_UNITS } from '../lib/recipe-engine.js';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidSchema = z.string().regex(UUID_REGEX, 'UUID 형식이어야 합니다.');

export const uuidParamSchema = z.object({ id: uuidSchema });

export const dateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다.')
  .refine(isValidDateString, '존재하지 않는 날짜입니다.');

export const nameSchema = z
  .string()
  .trim()
  .min(1, '이름을 입력해 주세요.')
  .max(50, '이름은 50자 이하여야 합니다.');

export const amountSchema = z
  .number()
  .finite('수량은 유한한 숫자여야 합니다.')
  .gt(0, '수량은 0보다 커야 합니다.')
  .max(1_000_000, '수량이 너무 큽니다.');

export const unitSchema = z.enum(SUPPORTED_UNITS);

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

export function parseWith<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.map((segment) => String(segment)).join('.'),
      message: issue.message,
      code: issue.code,
    }));
    throw new AppError(400, 'VALIDATION_ERROR', '요청 값이 올바르지 않습니다.', { issues });
  }
  return result.data;
}
