import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import { wipeFiles, readImageMultipart } from '../lib/upload.js';
import { requireAuthUser } from '../plugins/auth.js';
import { parseWith } from '../schemas/common.js';
import {
  createFridgeScanItemBodySchema,
  fridgeScanFieldsSchema,
  scanIdParamsSchema,
  scanItemParamsSchema,
  updateFridgeScanItemBodySchema,
} from '../schemas/fridge-scans.js';
import type { Services } from '../services/index.js';

/**
 * 기능 1 · 냉장고 촬영 재료 인식 (/v1/fridge-scans)
 * - POST   /v1/fridge-scans                          (multipart 이미지 → 인식 결과)
 * - GET    /v1/fridge-scans/:scan_id                 (분석 결과 조회)
 * - PATCH  /v1/fridge-scans/:scan_id/items/:item_id  (항목 수정 / 삭제 표시)
 * - POST   /v1/fridge-scans/:scan_id/items           (항목 직접 추가)
 * - POST   /v1/fridge-scans/:scan_id/commit          (내 냉장고에 저장)
 */
export async function fridgeScanRoutes(
  app: FastifyInstance,
  opts: { services: Services; config: AppConfig },
): Promise<void> {
  const { fridgeScans } = opts.services;

  app.post('/fridge-scans', { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = requireAuthUser(request);
    const { files, fields } = await readImageMultipart(request, {
      fileFields: ['images', 'image'],
      minFiles: 1,
      maxFiles: opts.config.maxUploadFiles,
      maxFileBytes: opts.config.maxUploadBytes,
      maxTotalBytes: opts.config.maxTotalUploadBytes,
    });
    try {
      const parsedFields = parseWith(fridgeScanFieldsSchema, fields);
      const result = await fridgeScans.create(user.id, {
        source: parsedFields.source ?? 'camera',
        files,
      });
      return reply.code(201).send(result);
    } finally {
      // 서비스에서 이미 파기했더라도 안전하게 한 번 더 (버퍼를 0으로 덮어쓴다)
      wipeFiles(files);
    }
  });

  app.get('/fridge-scans/:scan_id', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(scanIdParamsSchema, request.params);
    return fridgeScans.get(requireAuthUser(request).id, params.scan_id);
  });

  app.patch(
    '/fridge-scans/:scan_id/items/:item_id',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = parseWith(scanItemParamsSchema, request.params);
      const body = parseWith(updateFridgeScanItemBodySchema, request.body ?? {});
      return fridgeScans.updateItem(
        requireAuthUser(request).id,
        params.scan_id,
        params.item_id,
        body,
      );
    },
  );

  app.post(
    '/fridge-scans/:scan_id/items',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = parseWith(scanIdParamsSchema, request.params);
      const body = parseWith(createFridgeScanItemBodySchema, request.body ?? {});
      const result = await fridgeScans.addItem(requireAuthUser(request).id, params.scan_id, body);
      return reply.code(201).send(result);
    },
  );

  app.post('/fridge-scans/:scan_id/commit', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(scanIdParamsSchema, request.params);
    return fridgeScans.commit(requireAuthUser(request).id, params.scan_id);
  });
}
