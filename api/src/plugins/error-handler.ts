/**
 * 오류 응답 봉투
 *   { "error": { "code": string, "message": string, "details": unknown } }
 * - 내부 오류의 메시지·스택·요청 본문·업로드 버퍼는 응답·로그에 남기지 않는다.
 */

import type { FastifyError, FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors.js';

function sendError(
  reply: { code: (statusCode: number) => { send: (payload: unknown) => unknown } },
  statusCode: number,
  code: string,
  message: string,
  details: unknown,
): void {
  reply.code(statusCode).send({ error: { code, message, details: details ?? null } });
}

export function registerErrorHandler(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0];
    sendError(reply, 404, 'NOT_FOUND', '요청한 경로를 찾을 수 없습니다.', {
      method: request.method,
      path,
    });
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      sendError(reply, error.statusCode, error.code, error.message, error.details);
      return;
    }

    const fastifyError = error as FastifyError;
    const statusCode = typeof fastifyError.statusCode === 'number' ? fastifyError.statusCode : 500;
    const code = fastifyError.code ?? '';

    if (code === 'FST_REQ_FILE_TOO_LARGE' || code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      sendError(reply, 413, 'PAYLOAD_TOO_LARGE', '요청 본문 또는 파일 크기가 제한을 넘었습니다.', null);
      return;
    }
    if (code === 'FST_FILES_LIMIT' || code === 'FST_PARTS_LIMIT') {
      sendError(reply, 422, 'TOO_MANY_FILES', '업로드한 파일 수가 제한을 넘었습니다.', null);
      return;
    }
    if (
      code === 'FST_INVALID_MULTIPART_CONTENT_TYPE' ||
      code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' ||
      statusCode === 415
    ) {
      sendError(reply, 415, 'UNSUPPORTED_MEDIA_TYPE', '지원하지 않는 Content-Type 입니다.', null);
      return;
    }
    if (statusCode === 413) {
      sendError(reply, 413, 'PAYLOAD_TOO_LARGE', '요청 본문 또는 파일 크기가 제한을 넘었습니다.', null);
      return;
    }
    if (statusCode === 400 || code.startsWith('FST_ERR_CTP_')) {
      sendError(reply, 400, 'VALIDATION_ERROR', '요청 본문을 해석할 수 없습니다.', null);
      return;
    }
    if (statusCode === 404) {
      sendError(reply, 404, 'NOT_FOUND', '요청한 리소스를 찾을 수 없습니다.', null);
      return;
    }

    // 내부 오류는 이름·코드만 남긴다. (메시지·본문·버퍼 금지)
    request.log.error({ error_name: fastifyError.name, error_code: code || 'UNKNOWN' }, '처리되지 않은 서버 오류');
    sendError(reply, 500, 'INTERNAL_ERROR', '서버 내부 오류가 발생했습니다.', null);
  });
}
