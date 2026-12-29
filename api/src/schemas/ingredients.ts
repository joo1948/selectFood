import { z } from 'zod';
import { amountSchema, dateStringSchema, nameSchema, unitSchema } from './common.js';
import { paginationQuerySchema } from './pagination.js';

export const listIngredientsQuerySchema = paginationQuerySchema.extend({
  expiring_soon: z
    .enum(['true', 'false'], { error: 'expiring_soon은 true 또는 false여야 합니다.' })
    .transform((value) => value === 'true')
    .optional(),
});

export const createIngredientBodySchema = z.object({
  name: nameSchema,
  amount: amountSchema,
  unit: unitSchema,
  expires_on: dateStringSchema.nullish(),
});

export const updateIngredientBodySchema = z
  .object({
    name: nameSchema.optional(),
    amount: amountSchema.optional(),
    unit: unitSchema.optional(),
    expires_on: dateStringSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: '수정할 필드를 하나 이상 보내 주세요.',
  });
