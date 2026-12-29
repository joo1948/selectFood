/**
 * GET /v1/meta/app-config 응답
 * - 앱 이름, 필터 목록, 지원 단위, 업로드·페이지네이션 규칙 등 클라이언트가 알아야 할 메타 정보.
 */

import type { AppConfig } from '../config.js';
import { COUNT_UNITS, EXPIRING_DAYS, FILTER_DEFS, SUPPORTED_UNITS } from '../lib/recipe-engine.js';
import { ACCEPTED_IMAGE_TYPES } from '../lib/upload.js';
import { SHOPPING_MALLS } from '../repositories/data/seed.js';
import { MAX_LIMIT, DEFAULT_LIMIT } from '../schemas/pagination.js';

export function buildAppConfigMeta(config: AppConfig) {
  return {
    app_name: config.appName,
    api_version: 'v1',
    auth_mode: config.authMode,
    timezone: 'Asia/Seoul',
    date_format: 'YYYY-MM-DD',
    timestamp_format: 'ISO-8601 UTC',
    expiring_days_threshold: EXPIRING_DAYS,
    count_units: [...COUNT_UNITS],
    supported_units: [...SUPPORTED_UNITS],
    filters: FILTER_DEFS.map((filter) => ({
      id: filter.id,
      label: filter.label,
      tag: filter.tag,
    })),
    recipe_tabs: [
      { id: 'ready', label: '바로 가능' },
      { id: 'almost', label: '거의 가능' },
    ],
    shopping_malls: [...SHOPPING_MALLS],
    uploads: {
      accepted_image_types: [...ACCEPTED_IMAGE_TYPES],
      max_file_bytes: config.maxUploadBytes,
      max_files: config.maxUploadFiles,
      max_total_bytes: config.maxTotalUploadBytes,
      storage: 'memory_only',
    },
    pagination: {
      default_limit: DEFAULT_LIMIT,
      max_limit: MAX_LIMIT,
      cursor_param: 'cursor',
      limit_param: 'limit',
      offset_supported: false,
    },
    vision_provider: config.visionProvider,
  };
}
