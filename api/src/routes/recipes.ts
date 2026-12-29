import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../plugins/auth.js';
import { parseWith } from '../schemas/common.js';
import { rejectForbiddenQueryParams, resolveLimit } from '../schemas/pagination.js';
import { listRecipesQuerySchema, recipeIdParamsSchema } from '../schemas/recipes.js';
import { resolveTagIds } from '../lib/recipe-engine.js';
import type { Services } from '../services/index.js';

/**
 * 기능 2 · 요리 추천 & 레시피 상세 (/v1/recipes)
 * - GET  /v1/recipes?tab=ready|almost&tags=...&cursor=&limit=
 * - GET  /v1/recipes/:id
 * - POST /v1/recipes/:id/complete
 */
export async function recipeRoutes(
  app: FastifyInstance,
  opts: { services: Services },
): Promise<void> {
  const { recipes } = opts.services;

  app.get('/recipes', { preHandler: [app.authenticate] }, async (request) => {
    rejectForbiddenQueryParams(request.query);
    const query = parseWith(listRecipesQuerySchema, request.query ?? {});
    const rawTags = query.tags
      ? query.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      : [];
    const tagIds = resolveTagIds(rawTags);
    return recipes.list(requireAuthUser(request).id, {
      tab: query.tab ?? 'ready',
      tagIds,
      cursor: query.cursor,
      limit: resolveLimit(query),
    });
  });

  app.get('/recipes/:id', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(recipeIdParamsSchema, request.params);
    return recipes.detail(requireAuthUser(request).id, params.id);
  });

  app.post('/recipes/:id/complete', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(recipeIdParamsSchema, request.params);
    return recipes.complete(requireAuthUser(request).id, params.id);
  });
}
