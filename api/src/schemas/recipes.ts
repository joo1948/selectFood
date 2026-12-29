import { z } from 'zod';
import { paginationQuerySchema } from './pagination.js';

export const listRecipesQuerySchema = paginationQuerySchema.extend({
  tab: z.enum(['ready', 'almost'], { error: 'tab은 ready 또는 almost여야 합니다.' }).optional(),
  tags: z.string().max(200, 'tags 값이 너무 깁니다.').optional(),
});

export const recipeIdParamsSchema = z.object({
  id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/, '레시피 ID 형식이 올바르지 않습니다.'),
});
