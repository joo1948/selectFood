/**
 * 커서 페이지네이션 쿼리
 * - `?cursor=<opaque>&limit=<1..50>` · 기본 20, 최대 50
 * - `offset`(및 `page`) 파라미터는 금지 → 400 INVALID_QUERY
 */

import { z } from 'zod';
import { AppError } from '../lib/errors.js';

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;

const limitSchema = z
  .string()
  .regex(/^\d+$/, `limit은 1~${MAX_LIMIT} 사이의 정수여야 합니다.`)
  .transform((value) => Number(value))
  .refine(
    (value) => Number.isInteger(value) && value >= 1 && value <= MAX_LIMIT,
    `limit은 1~${MAX_LIMIT} 사이여야 합니다.`,
  );

export const paginationQuerySchema = z.object({
  cursor: z
    .string()
    .min(1, 'cursor가 비어 있습니다.')
    .max(512, 'cursor가 너무 깁니다.')
    .optional(),
  limit: limitSchema.optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export function resolveLimit(query: PaginationQuery): number {
  return query.limit ?? DEFAULT_LIMIT;
}

/** offset 같은 금지 파라미터가 있으면 400 INVALID_QUERY 로 거부한다. */
export function rejectForbiddenQueryParams(
  query: unknown,
  forbidden: string[] = ['offset', 'page'],
): void {
  if (!query || typeof query !== 'object') return;
  for (const param of forbidden) {
    if (Object.prototype.hasOwnProperty.call(query, param)) {
      throw new AppError(
        400,
        'INVALID_QUERY',
        `${param} 파라미터는 지원하지 않습니다. 커서 페이지네이션(cursor, limit)을 사용하세요.`,
        { param, allowed: ['cursor', 'limit'] },
      );
    }
  }
}
