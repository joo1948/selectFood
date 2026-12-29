/**
 * 커서 페이지네이션
 * - `offset` 은 지원하지 않는다. 커서는 정렬 키(마지막으로 받은 항목의 키)만 담은 불투명 문자열이다.
 * - 클라이언트는 이전 응답의 `next_cursor` 값을 그대로 되돌려 보내면 된다.
 */

import { AppError } from './errors.js';

export interface IngredientCursor {
  /** expires_on (null = 유통기한 없음) */
  e: string | null;
  /** created_at (ISO-8601 UTC) */
  c: string;
  /** id (uuid) */
  i: string;
}

export interface RecipeCursor {
  /** 마지막으로 받은 레시피 id */
  a: string;
}

const MAX_CURSOR_LENGTH = 512;

function invalidCursor(): AppError {
  return new AppError(400, 'VALIDATION_ERROR', 'cursor 값이 올바르지 않습니다.', {
    issues: [
      {
        path: 'cursor',
        message: '유효하지 않은 커서입니다. 이전 응답의 next_cursor 값을 그대로 사용하세요.',
        code: 'custom',
      },
    ],
  });
}

function encode(payload: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify({ v: 1, ...payload }), 'utf8').toString('base64url');
}

function decode(raw: string, kind: string): Record<string, unknown> {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_CURSOR_LENGTH) {
    throw invalidCursor();
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
    const record = parsed as Record<string, unknown>;
    if (record.v !== 1 || record.k !== kind) throw new Error('kind');
    return record;
  } catch {
    throw invalidCursor();
  }
}

export function encodeIngredientCursor(cursor: IngredientCursor): string {
  return encode({ k: 'ingredients', e: cursor.e, c: cursor.c, i: cursor.i });
}

export function decodeIngredientCursor(raw: string): IngredientCursor {
  const record = decode(raw, 'ingredients');
  const validExpires = record.e === null || typeof record.e === 'string';
  if (!validExpires || typeof record.c !== 'string' || typeof record.i !== 'string') {
    throw invalidCursor();
  }
  return { e: record.e as string | null, c: record.c, i: record.i };
}

export function encodeRecipeCursor(cursor: RecipeCursor): string {
  return encode({ k: 'recipes', a: cursor.a });
}

export function decodeRecipeCursor(raw: string): RecipeCursor {
  const record = decode(raw, 'recipes');
  if (typeof record.a !== 'string' || record.a.length === 0) throw invalidCursor();
  return { a: record.a };
}
