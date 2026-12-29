import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import { wipeFiles, readImageMultipart } from '../lib/upload.js';
import { requireAuthUser } from '../plugins/auth.js';
import {
  cartImportFieldsSchema,
  cartImportItemParamsSchema,
  cartImportParamsSchema,
  createCartImportBodySchema,
  updateCartImportItemBodySchema,
} from '../schemas/cart-imports.js';
import { parseWith } from '../schemas/common.js';
import type { Services } from '../services/index.js';

/**
 * 기능 3 · 쇼핑 주문내역·장바구니 연동 (/v1/cart-imports)
 * - POST   /v1/cart-imports                                 (캡처 multipart 또는 JSON shared_text)
 * - GET    /v1/cart-imports/:import_id
 * - PATCH  /v1/cart-imports/:import_id/items/:item_id
 * - GET    /v1/cart-imports/:import_id/recommendations     (09 구매 후 추천)
 * - POST   /v1/cart-imports/:import_id/commit               (구매했어요 · 내 냉장고에 추가)
 */
export async function cartImportRoutes(
  app: FastifyInstance,
  opts: { services: Services; config: AppConfig },
): Promise<void> {
  const { cartImports } = opts.services;

  app.post('/cart-imports', { preHandler: [app.authenticate] }, async (request, reply) => {
    const user = requireAuthUser(request);

    if (request.isMultipart()) {
      const { files, fields } = await readImageMultipart(request, {
        fileFields: ['image'],
        minFiles: 1,
        maxFiles: 1,
        maxFileBytes: opts.config.maxUploadBytes,
        maxTotalBytes: opts.config.maxUploadBytes,
      });
      try {
        const parsedFields = parseWith(cartImportFieldsSchema, fields);
        const file = files[0]!;
        const result = await cartImports.createFromImage(user.id, {
          image: { buffer: file.buffer, mimeType: file.mimeType },
          mall: parsedFields.mall ?? null,
        });
        return reply.code(201).send(result);
      } finally {
        wipeFiles(files);
      }
    }

    // JSON: 쇼핑 앱에서 공유한 상품 텍스트
    const body = parseWith(createCartImportBodySchema, request.body ?? {});
    const result = await cartImports.createFromText(user.id, {
      sharedText: body.shared_text,
      mall: body.mall ?? null,
    });
    return reply.code(201).send(result);
  });

  app.get('/cart-imports/:import_id', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(cartImportParamsSchema, request.params);
    return cartImports.get(requireAuthUser(request).id, params.import_id);
  });

  app.patch(
    '/cart-imports/:import_id/items/:item_id',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = parseWith(cartImportItemParamsSchema, request.params);
      const body = parseWith(updateCartImportItemBodySchema, request.body ?? {});
      return cartImports.updateItem(
        requireAuthUser(request).id,
        params.import_id,
        params.item_id,
        body,
      );
    },
  );

  app.get(
    '/cart-imports/:import_id/recommendations',
    { preHandler: [app.authenticate] },
    async (request) => {
      const params = parseWith(cartImportParamsSchema, request.params);
      return cartImports.recommendations(requireAuthUser(request).id, params.import_id);
    },
  );

  app.post('/cart-imports/:import_id/commit', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(cartImportParamsSchema, request.params);
    return cartImports.commit(requireAuthUser(request).id, params.import_id);
  });
}
