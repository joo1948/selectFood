/**
 * Fastify 앱 조립
 * - 설정·CORS·멀티파트·오류 핸들러·인증 훅·서비스·라우트를 한곳에서 연결한다.
 * - 테스트는 `buildServer({ config: { logLevel: 'silent' } })` 후 `app.inject()` 로 호출한다.
 */

import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig, type AppConfig } from './config.js';
import { registerAuth, type TokenVerifier } from './plugins/auth.js';
import { registerCors } from './plugins/cors.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import {
  InMemoryDatabase,
  createInMemoryRepositories,
} from './repositories/in-memory/in-memory-repositories.js';
import { cartImportRoutes } from './routes/cart-imports.js';
import { fridgeScanRoutes } from './routes/fridge-scans.js';
import { healthRoutes } from './routes/health.js';
import { ingredientRoutes } from './routes/ingredients.js';
import { metaRoutes } from './routes/meta.js';
import { recipeRoutes } from './routes/recipes.js';
import { createServices } from './services/index.js';
import { createCartParserAdapter } from './services/cart-parser/cart-parser-adapter.js';
import { createVisionAdapter } from './services/vision/vision-adapter.js';

export interface BuildServerOptions {
  /** 환경 변수 대신 덮어쓸 설정 (테스트용) */
  config?: Partial<AppConfig>;
  /** Supabase JWT 검증 함수 주입 (테스트용) */
  tokenVerifier?: TokenVerifier;
  /** 인메모리 DB 공유 (테스트용) */
  database?: InMemoryDatabase;
}

export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const config: AppConfig = { ...loadConfig(), ...options.config };

  const logger =
    config.logLevel === 'silent'
      ? false
      : {
          level: config.logLevel,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
            ],
            censor: '[REDACTED]',
          },
        };

  const app = Fastify({
    logger,
    bodyLimit: 1_048_576, // JSON 본문 1MB 제한 (이미지는 멀티파트로만 받는다)
    trustProxy: true,
  });

  await registerCors(app, config);

  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadBytes,
      files: config.maxUploadFiles,
      fields: 10,
      parts: 20,
      fieldSize: 1024,
    },
  });

  registerErrorHandler(app);
  registerAuth(app, { config, tokenVerifier: options.tokenVerifier });

  const database = options.database ?? new InMemoryDatabase();
  const repos = createInMemoryRepositories(database);
  const services = createServices({
    config,
    repos,
    visionAdapter: createVisionAdapter(config),
    cartParser: createCartParserAdapter(),
  });

  await app.register(healthRoutes, { config });

  await app.register(
    async (v1) => {
      await v1.register(metaRoutes, { config });
      await v1.register(ingredientRoutes, { services });
      await v1.register(fridgeScanRoutes, { services, config });
      await v1.register(recipeRoutes, { services });
      await v1.register(cartImportRoutes, { services, config });
    },
    { prefix: '/v1' },
  );

  return app;
}
