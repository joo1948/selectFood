import type { FastifyInstance } from 'fastify';
import { requireAuthUser } from '../plugins/auth.js';
import { uuidParamSchema, parseWith } from '../schemas/common.js';
import {
  createIngredientBodySchema,
  listIngredientsQuerySchema,
  updateIngredientBodySchema,
} from '../schemas/ingredients.js';
import { rejectForbiddenQueryParams, resolveLimit } from '../schemas/pagination.js';
import type { Services } from '../services/index.js';

/** 기능 1 · 내 냉장고 재료 (/v1/ingredients) */
export async function ingredientRoutes(
  app: FastifyInstance,
  opts: { services: Services },
): Promise<void> {
  const { ingredients } = opts.services;

  app.get('/ingredients', { preHandler: [app.authenticate] }, async (request) => {
    rejectForbiddenQueryParams(request.query);
    const query = parseWith(listIngredientsQuerySchema, request.query ?? {});
    return ingredients.list(requireAuthUser(request).id, {
      cursor: query.cursor,
      limit: resolveLimit(query),
      expiringSoon: query.expiring_soon ?? false,
    });
  });

  app.post('/ingredients', { preHandler: [app.authenticate] }, async (request, reply) => {
    const body = parseWith(createIngredientBodySchema, request.body ?? {});
    const result = await ingredients.create(requireAuthUser(request).id, {
      name: body.name,
      amount: body.amount,
      unit: body.unit,
      expires_on: body.expires_on ?? null,
    });
    return reply.code(201).send(result);
  });

  app.patch('/ingredients/:id', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(uuidParamSchema, request.params);
    const body = parseWith(updateIngredientBodySchema, request.body ?? {});
    return ingredients.update(requireAuthUser(request).id, params.id, body);
  });

  app.delete('/ingredients/:id', { preHandler: [app.authenticate] }, async (request) => {
    const params = parseWith(uuidParamSchema, request.params);
    return ingredients.remove(requireAuthUser(request).id, params.id);
  });
}
