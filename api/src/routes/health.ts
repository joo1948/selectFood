import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';

/** 헬스 체크: GET /health → { data: { status: "ok", app_name } } */
export async function healthRoutes(app: FastifyInstance, opts: { config: AppConfig }): Promise<void> {
  app.get('/health', async () => ({
    data: {
      status: 'ok',
      app_name: opts.config.appName,
    },
  }));
}
