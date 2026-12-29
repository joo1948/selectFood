/**
 * 테스트 공용 도우미
 * - 모든 API 테스트는 Fastify `app.inject()` 로 실제 라우트·플러그인·검증을 그대로 통과시킨다.
 */

import assert from 'node:assert/strict';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildServer, type BuildServerOptions } from '../src/app.js';
import { DEMO_USER_ID } from '../src/config.js';

export { DEMO_USER_ID };

export async function createTestServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  return buildServer({
    ...options,
    config: {
      logLevel: 'silent',
      authMode: 'demo',
      appName: 'selectFood',
      nodeEnv: 'test',
      ...options.config,
    },
  });
}

/** 가짜 JPEG 바이너리 (실제 이미지 해석은 하지 않는다) */
export function makeFakeImage(size = 256): Buffer {
  const buffer = Buffer.alloc(size, 0x5a);
  buffer[0] = 0xff;
  buffer[1] = 0xd8;
  buffer[2] = 0xff;
  buffer[3] = 0xe0;
  return buffer;
}

export type MultipartPart =
  | { name: string; value: string }
  | { name: string; filename: string; mimeType: string; buffer: Buffer };

/** Node의 FormData/Response로 multipart/form-data payload 를 만든다. */
export async function multipartPayload(
  parts: MultipartPart[],
): Promise<{ payload: Buffer; headers: Record<string, string> }> {
  const form = new FormData();
  for (const part of parts) {
    if ('buffer' in part) {
      form.append(part.name, new Blob([new Uint8Array(part.buffer)], { type: part.mimeType }), part.filename);
    } else {
      form.append(part.name, part.value);
    }
  }
  const response = new Response(form);
  const contentType = response.headers.get('content-type');
  if (!contentType) throw new Error('multipart Content-Type 을 만들지 못했습니다.');
  const payload = Buffer.from(await response.arrayBuffer());
  return { payload, headers: { 'content-type': contentType } };
}

export async function jsonRequest<T = any>(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
): Promise<{ res: LightMyRequestResponse; statusCode: number; body: T }> {
  const res = await app.inject({
    method,
    url,
    headers: payload === undefined ? headers : { 'content-type': 'application/json', ...headers },
    payload: payload === undefined ? undefined : JSON.stringify(payload),
  });
  return { res, statusCode: res.statusCode, body: res.json() as T };
}

/** 객체의 모든 키가 snake_case 인지 재귀적으로 확인한다. */
export function assertSnakeCaseKeys(value: unknown, path = '$'): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertSnakeCaseKeys(item, `${path}[${index}]`));
    return;
  }
  if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      assert.match(key, /^[a-z][a-z0-9_]*$/, `snake_case 위반: ${path}.${key}`);
      assertSnakeCaseKeys(child, `${path}.${key}`);
    }
  }
}

/** 성공 응답 봉투(`{ data }` 또는 `{ data, next_cursor }`)인지 확인한다. */
export function assertSuccessEnvelope(body: unknown): void {
  assert.ok(body && typeof body === 'object', '응답 본문이 객체여야 합니다.');
  const record = body as Record<string, unknown>;
  assert.ok('data' in record, '성공 응답에는 data 가 있어야 합니다.');
  assert.ok(!('error' in record), '성공 응답에 error 가 있으면 안 됩니다.');
}

/** 오류 응답 봉투(`{ error: { code, message, details } }`)인지 확인한다. */
export function assertErrorEnvelope(
  body: unknown,
  expected: { statusCode: number; code: string },
): { code: string; message: string; details: any } {
  const record = body as { error?: { code?: string; message?: string; details?: unknown } };
  assert.ok(record.error, '오류 응답에는 error 봉투가 있어야 합니다.');
  assert.equal(record.error!.code, expected.code);
  assert.equal(typeof record.error!.message, 'string');
  assert.ok(record.error!.message!.length > 0);
  assert.ok('details' in record.error!);
  return record.error as { code: string; message: string; details: any };
}

export function isIsoUtc(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return false;
  return !Number.isNaN(Date.parse(value));
}
