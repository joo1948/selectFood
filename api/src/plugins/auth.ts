/**
 * 인증 플러그인
 * - `AUTH_MODE=demo` (개발·테스트 기본): Authorization 헤더와 무관하게 설정된 데모 사용자로 처리한다.
 *   클라이언트가 본문·쿼리·헤더로 보낸 user_id 는 절대 신뢰하지 않는다.
 * - `AUTH_MODE=supabase` (운영): `Authorization: Bearer <Supabase JWT>` 를 Supabase Auth `/auth/v1/user` 로 검증해
 *   사용자 id 를 얻는다. 검증 실패는 401 UNAUTHORIZED, 설정 누락은 503 AUTH_NOT_CONFIGURED (fail-closed).
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig, AuthMode } from '../config.js';
import { AppError } from '../lib/errors.js';

export interface AuthUser {
  id: string;
  mode: AuthMode;
}

/** Supabase JWT 검증 함수 (테스트에서 주입 가능) */
export type TokenVerifier = (token: string) => Promise<{ id: string }>;

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export function createSupabaseTokenVerifier(config: AppConfig): TokenVerifier | null {
  if (!config.supabaseUrl) return null;
  const baseUrl = config.supabaseUrl.replace(/\/+$/, '');
  const apiKey = config.supabaseServiceRoleKey ?? '';
  return async (token: string) => {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/auth/v1/user`, {
        headers: { apikey: apiKey, Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', '인증 서버에 연결하지 못했습니다.', null);
    }
    if (!response.ok) {
      throw new AppError(401, 'UNAUTHORIZED', '유효하지 않거나 만료된 토큰입니다.', null);
    }
    const data = (await response.json().catch(() => null)) as { id?: unknown } | null;
    if (!data || typeof data.id !== 'string' || data.id.length === 0) {
      throw new AppError(401, 'UNAUTHORIZED', '유효하지 않거나 만료된 토큰입니다.', null);
    }
    return { id: data.id };
  };
}

export function registerAuth(
  app: FastifyInstance,
  options: { config: AppConfig; tokenVerifier?: TokenVerifier },
): void {
  const { config } = options;
  const verifier =
    options.tokenVerifier ??
    (config.authMode === 'supabase' ? createSupabaseTokenVerifier(config) : null);

  app.decorateRequest('authUser', null);
  app.decorate('authenticate', async (request: FastifyRequest) => {
    if (config.authMode === 'demo') {
      request.authUser = { id: config.demoUserId, mode: 'demo' };
      return;
    }

    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authorization: Bearer <token> 헤더가 필요합니다.', null);
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) throw new AppError(401, 'UNAUTHORIZED', '토큰이 비어 있습니다.', null);
    if (!verifier) {
      throw new AppError(
        503,
        'AUTH_NOT_CONFIGURED',
        'Supabase 인증이 설정되지 않았습니다. (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)',
        null,
      );
    }

    try {
      const user = await verifier(token);
      request.authUser = { id: user.id, mode: 'supabase' };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(401, 'UNAUTHORIZED', '유효하지 않거나 만료된 토큰입니다.', null);
    }
  });
}

export function requireAuthUser(request: FastifyRequest): AuthUser {
  if (!request.authUser) {
    throw new AppError(401, 'UNAUTHORIZED', '인증이 필요합니다.', null);
  }
  return request.authUser;
}
