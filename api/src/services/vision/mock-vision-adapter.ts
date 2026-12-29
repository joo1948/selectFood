/**
 * 목 비전 어댑터
 * - `work/selectFood/src/data/appData.js` 의 RECOGNIZED_ITEMS 9개를 그대로 돌려준다.
 * - 김치·버섯은 `needs_review: true` (프론트엔드의 "확인 필요" 배지).
 */

import { RECOGNIZED_ITEMS_SEED } from '../../repositories/data/seed.js';
import type { VisionAdapter, VisionRecognitionItem } from './vision-adapter.js';

export class MockVisionAdapter implements VisionAdapter {
  readonly provider = 'mock';

  async analyze(): Promise<VisionRecognitionItem[]> {
    return RECOGNIZED_ITEMS_SEED.map((item) => ({
      name: item.name,
      amount: item.amount,
      unit: item.unit,
      needsReview: item.needsReview,
    }));
  }
}
