/**
 * 기능 1 · 냉장고 촬영 재료 인식 (02 카메라 촬영 → 03 인식 결과 확인 → 01)
 * - 업로드 이미지는 메모리 버퍼로만 받아 비전 어댑터에 넘기고, 분석 직후 0으로 덮어 파기한다.
 * - DB에는 `original_destroyed_at` 시각만 기록한다. (원본 바이너리·base64·URL 저장 금지)
 * - commit 은 프론트 `handleSaveToFridge` 와 같다:
 *     기존 재료는 이름이 같으면 수량·단위를 인식 결과 값으로 갱신, 없으면 새 재료로 추가.
 */

import { todayKst } from '../lib/date.js';
import { conflict, notFound, unprocessable } from '../lib/errors.js';
import { toFridgeScanDto } from '../lib/serializers.js';
import { wipeFiles, type UploadedFile } from '../lib/upload.js';
import type { FridgeScanEntity, FridgeScanSource, FridgeScanWithItems, Repositories } from '../repositories/repository.js';
import type { VisionAdapter, VisionRecognitionItem } from './vision/vision-adapter.js';
import { roundAmount, type IngredientService } from './ingredient-service.js';

export class FridgeScanService {
  constructor(
    private readonly repos: Repositories,
    private readonly vision: VisionAdapter,
    private readonly ingredients: IngredientService,
  ) {}

  private async requireScan(userId: string, scanId: string): Promise<FridgeScanWithItems> {
    const found = await this.repos.fridgeScans.findById(userId, scanId);
    if (!found) {
      throw notFound('FRIDGE_SCAN_NOT_FOUND', '냉장고 촬영 분석 결과를 찾을 수 없습니다.', {
        scan_id: scanId,
      });
    }
    return found;
  }

  private assertEditable(scan: FridgeScanEntity): void {
    if (scan.status === 'COMMITTED') {
      throw conflict('FRIDGE_SCAN_ALREADY_COMMITTED', '이미 냉장고에 저장한 인식 결과는 수정할 수 없습니다.', {
        scan_id: scan.id,
        committed_at: scan.committedAt,
      });
    }
  }

  /** 촬영/갤러리 이미지 분석 요청 */
  async create(userId: string, input: { source: FridgeScanSource; files: UploadedFile[] }) {
    const photoCount = input.files.length;
    const images = input.files.map((file) => ({ buffer: file.buffer, mimeType: file.mimeType }));

    let recognized: VisionRecognitionItem[];
    try {
      recognized = await this.vision.analyze(images);
    } finally {
      // 성공·실패와 무관하게 원본 이미지 버퍼를 즉시 파기
      for (const image of images) image.buffer.fill(0);
      wipeFiles(input.files);
    }

    const originalDestroyedAt = new Date().toISOString();
    if (recognized.length === 0) {
      throw unprocessable(
        'NO_INGREDIENTS_RECOGNIZED',
        '사진에서 재료를 찾지 못했어요. 다시 촬영하거나 직접 추가해 주세요.',
        null,
      );
    }

    const created = await this.repos.fridgeScans.create({
      userId,
      source: input.source,
      photoCount,
      visionProvider: this.vision.provider,
      originalDestroyedAt,
      items: recognized.map((item) => ({
        name: item.name.trim().slice(0, 50),
        amount: roundAmount(item.amount),
        unit: item.unit,
        needsReview: item.needsReview,
      })),
    });

    return { data: toFridgeScanDto(created.scan, created.items) };
  }

  async get(userId: string, scanId: string) {
    const found = await this.requireScan(userId, scanId);
    return { data: toFridgeScanDto(found.scan, found.items) };
  }

  /** 인식 항목 수정 / 삭제 표시(status='DELETED') */
  async updateItem(
    userId: string,
    scanId: string,
    itemId: string,
    patch: {
      name?: string;
      amount?: number;
      unit?: string;
      needs_review?: boolean;
      status?: 'ACTIVE' | 'DELETED';
    },
  ) {
    const found = await this.requireScan(userId, scanId);
    this.assertEditable(found.scan);

    const item = found.items.find((candidate) => candidate.id === itemId);
    if (!item) {
      throw notFound('FRIDGE_SCAN_ITEM_NOT_FOUND', '인식된 재료 항목을 찾을 수 없습니다.', {
        scan_id: scanId,
        item_id: itemId,
      });
    }

    const update: Parameters<Repositories['fridgeScans']['updateItem']>[3] = {};
    const edited = patch.name !== undefined || patch.amount !== undefined || patch.unit !== undefined;

    if (patch.name !== undefined) update.name = patch.name;
    if (patch.amount !== undefined) update.amount = roundAmount(patch.amount);
    if (patch.unit !== undefined) update.unit = patch.unit;
    if (patch.needs_review !== undefined) {
      update.needsReview = patch.needs_review;
    } else if (edited && item.status === 'ACTIVE') {
      // 사용자가 이름·수량·단위를 고치면 "확인 필요" 해제 (프론트 RecognizeResult 와 동일)
      update.needsReview = false;
    }
    if (patch.status !== undefined) {
      update.status = patch.status;
      update.deletedAt = patch.status === 'DELETED' ? new Date().toISOString() : null;
    }

    const updated = await this.repos.fridgeScans.updateItem(userId, scanId, itemId, update);
    return { data: toFridgeScanDto(updated.scan, updated.items) };
  }

  /** 인식 결과에 재료 직접 추가 (+ 재료 직접 추가) */
  async addItem(
    userId: string,
    scanId: string,
    input: { name: string; amount: number; unit: string; needs_review?: boolean },
  ) {
    const found = await this.requireScan(userId, scanId);
    this.assertEditable(found.scan);

    const updated = await this.repos.fridgeScans.addItem(userId, scanId, {
      name: input.name,
      amount: roundAmount(input.amount),
      unit: input.unit,
      needsReview: input.needs_review ?? false,
    });
    return { data: toFridgeScanDto(updated.scan, updated.items) };
  }

  /** 확인된 인식 결과를 내 냉장고에 저장 */
  async commit(userId: string, scanId: string, today: string = todayKst()) {
    const found = await this.requireScan(userId, scanId);
    this.assertEditable(found.scan);

    const activeItems = found.items.filter(
      (item) => item.status === 'ACTIVE' && item.name.trim() !== '',
    );
    if (activeItems.length === 0) {
      throw unprocessable(
        'NO_SCAN_ITEMS_TO_COMMIT',
        '냉장고에 저장할 인식 재료가 없습니다. 재료를 추가하거나 되살려 주세요.',
        { scan_id: scanId },
      );
    }

    const added: Array<{ ingredient_id: string; name: string; amount: number; unit: string }> = [];
    const updated: Array<{
      ingredient_id: string;
      name: string;
      previous_amount: number;
      previous_unit: string;
      amount: number;
      unit: string;
    }> = [];

    for (const item of activeItems) {
      const name = item.name.trim();
      const existing = await this.repos.ingredients.findActiveByName(userId, name);
      if (existing) {
        const next = await this.repos.ingredients.update(userId, existing.id, {
          amount: roundAmount(item.amount),
          unit: item.unit,
        });
        updated.push({
          ingredient_id: next.id,
          name: next.name,
          previous_amount: existing.amount,
          previous_unit: existing.unit,
          amount: next.amount,
          unit: next.unit,
        });
      } else {
        const created = await this.repos.ingredients.create({
          userId,
          name,
          amount: roundAmount(item.amount),
          unit: item.unit,
          expiresOn: null,
        });
        added.push({
          ingredient_id: created.id,
          name: created.name,
          amount: created.amount,
          unit: created.unit,
        });
      }
    }

    const committedAt = new Date().toISOString();
    const committed = await this.repos.fridgeScans.markCommitted(userId, scanId, committedAt);
    const summary = await this.ingredients.computeSummary(userId, today);

    return {
      data: {
        scan_id: committed.scan.id,
        status: committed.scan.status,
        committed_at: committed.scan.committedAt,
        added_count: added.length,
        updated_count: updated.length,
        saved_count: added.length + updated.length,
        added_ingredients: added,
        updated_ingredients: updated,
        scan: toFridgeScanDto(committed.scan, committed.items),
        summary,
        recipe_counts: summary.recipe_counts,
      },
    };
  }
}
