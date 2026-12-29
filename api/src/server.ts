/**
 * 서버 진입점
 *   npm run dev    → tsx watch src/server.ts
 *   npm run build && npm start → node dist/server.js
 */

import { buildServer } from './app.js';
import { loadConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await buildServer({ config });

  const shutdown = (signal: string): void => {
    app.log.info({ signal }, '서버를 종료합니다.');
    void app
      .close()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : 'UNKNOWN';
  console.error(`서버 시작 실패: ${name}`);
  process.exit(1);
});
