/**
 * 환경 설정
 * - 모든 값은 환경 변수로 주입한다. 비밀값은 코드 기본값으로 두지 않는다.
 * - 로컬/테스트에서는 DB·키 없이 `AUTH_MODE=demo`, `VISION_PROVIDER=mock` 으로 바로 동작한다.
 */

export type AuthMode = 'demo' | 'supabase';
export type VisionProvider = 'mock' | 'openai';

export interface AppConfig {
  /** 서비스 표시 이름 (응답·문구에 사용) */
  appName: string;
  port: number;
  host: string;
  nodeEnv: string;
  logLevel: string;
  /** demo: 모든 요청을 데모 사용자로 처리 / supabase: Supabase JWT 필수 */
  authMode: AuthMode;
  /** AUTH_MODE=demo 일 때 사용할 사용자 UUID */
  demoUserId: string;
  corsOrigins: '*' | string[];
  databaseUrl: string | null;
  supabaseUrl: string | null;
  supabaseServiceRoleKey: string | null;
  visionProvider: VisionProvider;
  visionModel: string;
  openaiApiKey: string | null;
  /** 업로드 이미지 1장 최대 크기 (바이트) */
  maxUploadBytes: number;
  /** 한 요청의 최대 이미지 장수 */
  maxUploadFiles: number;
  /** 한 요청의 이미지 전체 최대 크기 (바이트) */
  maxTotalUploadBytes: number;
}

/** 개발/테스트용 기본 데모 사용자 (클라이언트가 보낸 user_id 는 절대 쓰지 않는다) */
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001';

const DEFAULT_PORT = 3000;
const DEFAULT_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_UPLOAD_FILES = 4;
const DEFAULT_MAX_TOTAL_UPLOAD_BYTES = 20 * 1024 * 1024;

function emptyToNull(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function parsePort(raw: string | undefined): number {
  const value = emptyToNull(raw);
  if (value === null) return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT 값이 올바르지 않습니다: ${raw}`);
  }
  return port;
}

function parseCorsOrigins(raw: string | undefined): '*' | string[] {
  const value = emptyToNull(raw);
  if (value === null || value === '*') return '*';
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseAuthMode(raw: string | undefined, nodeEnv: string): AuthMode {
  const value = emptyToNull(raw);
  if (value === 'demo' || value === 'supabase') return value;
  if (value !== null) throw new Error(`AUTH_MODE 값이 올바르지 않습니다: ${raw}`);
  return nodeEnv === 'production' ? 'supabase' : 'demo';
}

function parseVisionProvider(raw: string | undefined): VisionProvider {
  const value = emptyToNull(raw);
  if (value === null || value === 'mock') return 'mock';
  if (value === 'openai') return 'openai';
  throw new Error(`VISION_PROVIDER 값이 올바르지 않습니다: ${raw}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = emptyToNull(env.NODE_ENV) ?? 'development';
  return {
    appName: emptyToNull(env.APP_NAME) ?? 'selectFood',
    port: parsePort(env.PORT),
    host: emptyToNull(env.HOST) ?? '0.0.0.0',
    nodeEnv,
    logLevel: emptyToNull(env.LOG_LEVEL) ?? (nodeEnv === 'test' ? 'silent' : 'info'),
    authMode: parseAuthMode(env.AUTH_MODE, nodeEnv),
    demoUserId: emptyToNull(env.DEMO_USER_ID) ?? DEMO_USER_ID,
    corsOrigins: parseCorsOrigins(env.CORS_ORIGINS),
    databaseUrl: emptyToNull(env.DATABASE_URL),
    supabaseUrl: emptyToNull(env.SUPABASE_URL),
    supabaseServiceRoleKey: emptyToNull(env.SUPABASE_SERVICE_ROLE_KEY),
    visionProvider: parseVisionProvider(env.VISION_PROVIDER),
    visionModel: emptyToNull(env.OPENAI_VISION_MODEL) ?? 'gpt-4o-mini',
    openaiApiKey: emptyToNull(env.OPENAI_API_KEY),
    maxUploadBytes: DEFAULT_MAX_UPLOAD_BYTES,
    maxUploadFiles: DEFAULT_MAX_UPLOAD_FILES,
    maxTotalUploadBytes: DEFAULT_MAX_TOTAL_UPLOAD_BYTES,
  };
}
