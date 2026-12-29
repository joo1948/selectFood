import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import { buildAppConfigMeta } from '../services/meta-service.js';

/** 앱 메타: GET /v1/meta/app-config (인증 불요) */
export async function metaRoutes(app: FastifyInstance, opts: { config: AppConfig }): Promise<void> {
  app.get('/meta/app-config', async () => ({
    data: buildAppConfigMeta(opts.config),
  }));
}
