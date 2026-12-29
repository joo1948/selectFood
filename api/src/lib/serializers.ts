/**
 * 응답 DTO 변환
 * - 모든 출력 키는 snake_case, 날짜는 YYYY-MM-DD(KST), 시각은 ISO-8601 UTC.
 * - 이미지 원본(바이너리·base64·URL)은 어떤 응답에도 포함하지 않는다. `original_destroyed_at` 시각만 기록한다.
 */

import type {
  CartImportEntity,
  CartImportItemEntity,
  FridgeScanEntity,
  FridgeScanItemEntity,
  IngredientEntity,
} from '../repositories/repository.js';
import { diffDays } from './date.js';
import { EXPIRING_DAYS } from './recipe-engine.js';

export interface IngredientDto {
  id: string;
  name: string;
  amount: number;
  unit: string;
  expires_on: string | null;
  d_day: number | null;
  is_expiring_soon: boolean;
  status: 'ACTIVE' | 'DELETED';
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function toIngredientDto(entity: IngredientEntity, today: string): IngredientDto {
  const dDay = entity.expiresOn ? diffDays(today, entity.expiresOn) : null;
  return {
    id: entity.id,
    name: entity.name,
    amount: entity.amount,
    unit: entity.unit,
    expires_on: entity.expiresOn,
    d_day: dDay,
    is_expiring_soon: dDay !== null && dDay <= EXPIRING_DAYS,
    status: entity.status,
    created_at: entity.createdAt,
    updated_at: entity.updatedAt,
    deleted_at: entity.deletedAt,
  };
}

export interface FridgeScanItemDto {
  id: string;
  name: string;
  amount: number;
  unit: string;
  needs_review: boolean;
  origin: 'VISION' | 'MANUAL';
  status: 'ACTIVE' | 'DELETED';
  created_at: string;
  updated_at: string;
}

export function toFridgeScanItemDto(item: FridgeScanItemEntity): FridgeScanItemDto {
  return {
    id: item.id,
    name: item.name,
    amount: item.amount,
    unit: item.unit,
    needs_review: item.needsReview,
    origin: item.origin,
    status: item.status,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

export interface FridgeScanDto {
  id: string;
  status: 'ANALYZED' | 'COMMITTED';
  source: 'camera' | 'gallery';
  photo_count: number;
  vision_provider: string;
  original_destroyed_at: string;
  committed_at: string | null;
  item_count: number;
  needs_review_count: number;
  deleted_item_count: number;
  items: FridgeScanItemDto[];
  created_at: string;
  updated_at: string;
}

export function toFridgeScanDto(
  scan: FridgeScanEntity,
  items: FridgeScanItemEntity[],
): FridgeScanDto {
  const active = items
    .filter((item) => item.status === 'ACTIVE')
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  return {
    id: scan.id,
    status: scan.status,
    source: scan.source,
    photo_count: scan.photoCount,
    vision_provider: scan.visionProvider,
    original_destroyed_at: scan.originalDestroyedAt,
    committed_at: scan.committedAt,
    item_count: active.length,
    needs_review_count: active.filter((item) => item.needsReview).length,
    deleted_item_count: items.length - active.length,
    items: active.map(toFridgeScanItemDto),
    created_at: scan.createdAt,
    updated_at: scan.updatedAt,
  };
}

export interface CartImportItemDto {
  id: string;
  product_name: string;
  mapped_name: string | null;
  is_food_ingredient: boolean;
  add_amount: number;
  add_unit: string | null;
  status: 'ACTIVE' | 'DELETED';
  created_at: string;
  updated_at: string;
}

export function toCartImportItemDto(item: CartImportItemEntity): CartImportItemDto {
  return {
    id: item.id,
    product_name: item.productName,
    mapped_name: item.mappedName,
    is_food_ingredient: item.isFoodIngredient,
    add_amount: item.addAmount,
    add_unit: item.addUnit,
    status: item.status,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
  };
}

export interface CartImportDto {
  id: string;
  status: 'ANALYZED' | 'COMMITTED';
  source: 'capture' | 'share_text';
  mall: string | null;
  original_destroyed_at: string;
  committed_at: string | null;
  product_count: number;
  food_ingredient_count: number;
  items: CartImportItemDto[];
  created_at: string;
  updated_at: string;
}

export function toCartImportDto(
  cartImport: CartImportEntity,
  items: CartImportItemEntity[],
): CartImportDto {
  const active = items
    .filter((item) => item.status === 'ACTIVE')
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  return {
    id: cartImport.id,
    status: cartImport.status,
    source: cartImport.source,
    mall: cartImport.mall,
    original_destroyed_at: cartImport.originalDestroyedAt,
    committed_at: cartImport.committedAt,
    product_count: active.length,
    food_ingredient_count: active.filter(
      (item) => item.isFoodIngredient && (item.mappedName ?? '').trim() !== '',
    ).length,
    items: active.map(toCartImportItemDto),
    created_at: cartImport.createdAt,
    updated_at: cartImport.updatedAt,
  };
}
