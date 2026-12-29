/**
 * OpenAI 비전 어댑터 (확장 포인트)
 * - `VISION_PROVIDER=openai` 와 `OPENAI_API_KEY` 가 있을 때만 실제로 호출된다.
 * - 이미지는 메모리 버퍼에서 data URL 로 만들어 요청 본문에만 쓰고, 저장·로깅하지 않는다.
 * - API 키는 요청 헤더에만 쓰며 오류 메시지·로그·응답에 절대 넣지 않는다.
 */

import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import { SUPPORTED_UNITS } from '../../lib/recipe-engine.js';
import type { VisionAdapter, VisionImage, VisionRecognitionItem } from './vision-adapter.js';

const OPENAI_CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions';

const chatCompletionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

const recognizedSchema = z.object({
  items: z.array(
    z.object({
      name: z.string().trim().min(1).max(50),
      amount: z.number().finite().positive().optional(),
      unit: z.string().optional(),
      confidence: z.number().min(0).max(1).optional(),
    }),
  ),
});

function buildPrompt(): string {
  return [
    '냉장고 사진에서 식재료를 찾아 JSON 객체로만 답하세요.',
    '형식: {"items":[{"name":"두부","amount":1,"unit":"모","confidence":0.92}]}',
    `단위는 다음 중 하나만 사용하세요: ${SUPPORTED_UNITS.join(', ')}`,
    '사진에서 확실하지 않은 재료는 confidence를 0.8 미만으로 적으세요.',
    '설명 문장이나 코드 블록 없이 JSON만 출력하세요.',
  ].join('\n');
}

const CONFIDENCE_REVIEW_THRESHOLD = 0.8;

export interface OpenAiVisionAdapterOptions {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class OpenAiVisionAdapter implements VisionAdapter {
  readonly provider = 'openai';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: OpenAiVisionAdapterOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 25_000;
  }

  async analyze(images: VisionImage[]): Promise<VisionRecognitionItem[]> {
    if (!this.apiKey) {
      throw new AppError(
        503,
        'VISION_NOT_CONFIGURED',
        '비전 API 키가 설정되지 않았습니다. (OPENAI_API_KEY)',
        null,
      );
    }

    const content: Array<Record<string, unknown>> = [{ type: 'text', text: buildPrompt() }];
    for (const image of images) {
      content.push({
        type: 'image_url',
        image_url: { url: `data:${image.mimeType};base64,${image.buffer.toString('base64')}` },
      });
    }

    let response: Response;
    try {
      response = await this.fetchImpl(OPENAI_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          response_format: { type: 'json_object' },
          temperature: 0,
          messages: [
            { role: 'system', content: '당신은 냉장고 사진에서 식재료를 인식하는 도우미입니다.' },
            { role: 'user', content },
          ],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new AppError(502, 'VISION_UPSTREAM_ERROR', '비전 API 호출에 실패했습니다.', null);
    }

    if (!response.ok) {
      throw new AppError(502, 'VISION_UPSTREAM_ERROR', '비전 API 호출에 실패했습니다.', {
        upstream_status: response.status,
      });
    }

    const completion = chatCompletionSchema.safeParse(await response.json().catch(() => null));
    if (!completion.success) {
      throw new AppError(502, 'VISION_UPSTREAM_ERROR', '비전 API 응답 형식이 올바르지 않습니다.', null);
    }

    let parsedContent: unknown;
    try {
      parsedContent = JSON.parse(completion.data.choices[0]!.message.content);
    } catch {
      throw new AppError(502, 'VISION_UPSTREAM_ERROR', '비전 API 응답 형식이 올바르지 않습니다.', null);
    }

    const parsed = recognizedSchema.safeParse(parsedContent);
    if (!parsed.success) {
      throw new AppError(502, 'VISION_UPSTREAM_ERROR', '비전 API 응답 형식이 올바르지 않습니다.', null);
    }

    return parsed.data.items.map((item) => {
      const knownUnit = SUPPORTED_UNITS.find((unit) => unit === item.unit);
      return {
        name: item.name,
        amount: item.amount ?? 1,
        unit: knownUnit ?? '개',
        needsReview: item.confidence === undefined || item.confidence < CONFIDENCE_REVIEW_THRESHOLD,
      };
    });
  }
}
