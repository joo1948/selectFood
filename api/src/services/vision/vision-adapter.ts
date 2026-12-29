/**
 * 비전(재료 인식) 어댑터 경계
 * - 이미지 버퍼는 메모리에서만 어댑터로 전달되고, 반환 후 호출부(fridge-scan-service)가 즉시 0으로 덮어 파기한다.
 * - 기본은 목 어댑터(MockVisionAdapter), `VISION_PROVIDER=openai` + `OPENAI_API_KEY` 설정 시 OpenAI 어댑터를 쓴다.
 */

import type { AppConfig } from '../../config.js';
import { MockVisionAdapter } from './mock-vision-adapter.js';
import { OpenAiVisionAdapter } from './openai-vision-adapter.js';

export interface VisionImage {
  buffer: Buffer;
  mimeType: string;
}

export interface VisionRecognitionItem {
  name: string;
  amount: number;
  unit: string;
  needsReview: boolean;
}

export interface VisionAdapter {
  readonly provider: string;
  analyze(images: VisionImage[]): Promise<VisionRecognitionItem[]>;
}

export function createVisionAdapter(config: AppConfig): VisionAdapter {
  if (config.visionProvider === 'openai') {
    return new OpenAiVisionAdapter({
      apiKey: config.openaiApiKey ?? '',
      model: config.visionModel,
    });
  }
  return new MockVisionAdapter();
}
