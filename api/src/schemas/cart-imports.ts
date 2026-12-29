import { z } from 'zod';
import { SHOPPING_MALLS } from '../repositories/data/seed.js';
import { amountSchema, unitSchema, uuidSchema } from './common.js';

export const cartImportParamsSchema = z.object({ import_id: uuidSchema });

export const cartImportItemParamsSchema = z.object({
  import_id: uuidSchema,
  item_id: uuidSchema,
});

export const createCartImportBodySchema = z.object({
  shared_text: z
    .string()
    .min(1, '공유한 상품 텍스트를 입력해 주세요.')
    .max(5000, '텍스트는 5000자 이하여야 합니다.'),
  mall: z.enum(SHOPPING_MALLS, { error: `mall은 ${SHOPPING_MALLS.join(', ')} 중 하나여야 합니다.` }).optional(),
});

/** 캡처 업로드 멀티파트의 텍스트 필드 */
export const cartImportFieldsSchema = z.object({
  mall: z.enum(SHOPPING_MALLS, { error: `mall은 ${SHOPPING_MALLS.join(', ')} 중 하나여야 합니다.` }).optional(),
});

export const updateCartImportItemBodySchema = z
  .object({
    mapped_name: z.string().trim().max(50, '재료 이름은 50자 이하여야 합니다.').nullable().optional(),
    is_food_ingredient: z.boolean().optional(),
    add_amount: amountSchema.optional(),
    add_unit: unitSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: '수정할 필드를 하나 이상 보내 주세요.',
  });
