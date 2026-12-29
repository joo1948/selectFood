import { z } from 'zod';
import { amountSchema, nameSchema, unitSchema, uuidSchema } from './common.js';

export const scanIdParamsSchema = z.object({ scan_id: uuidSchema });

export const scanItemParamsSchema = z.object({
  scan_id: uuidSchema,
  item_id: uuidSchema,
});

/** 멀티파트 필드 (파일 외 텍스트 필드) */
export const fridgeScanFieldsSchema = z.object({
  source: z.enum(['camera', 'gallery'], { error: 'source는 camera 또는 gallery여야 합니다.' }).optional(),
});

export const updateFridgeScanItemBodySchema = z
  .object({
    name: nameSchema.optional(),
    amount: amountSchema.optional(),
    unit: unitSchema.optional(),
    needs_review: z.boolean().optional(),
    status: z.enum(['ACTIVE', 'DELETED'], { error: 'status는 ACTIVE 또는 DELETED여야 합니다.' }).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: '수정할 필드를 하나 이상 보내 주세요.',
  });

export const createFridgeScanItemBodySchema = z.object({
  name: nameSchema,
  amount: amountSchema,
  unit: unitSchema,
  needs_review: z.boolean().optional(),
});
