/**
 * 인메모리 저장소 (로컬 실행·테스트 기본값)
 * - DB·키 없이 바로 동작하도록 프로세스 메모리에만 데이터를 둔다. 서버를 끄면 사라진다.
 * - 처음 접근한 사용자에게는 `work/selectFood` 와 동일한 초기 냉장고 12개를 시드한다.
 * - 정렬·커서 규칙은 `supabase/migrations/0001_init.sql` 의 인덱스 순서와 맞춘다.
 *     ingredients: expires_on ASC NULLS LAST, created_at ASC, id ASC
 */

import { randomUUID } from 'node:crypto';
import { addDays, todayKst } from '../../lib/date.js';
import { notFound } from '../../lib/errors.js';
import { INITIAL_FRIDGE_SEED } from '../data/seed.js';
import type {
  CartImportEntity,
  CartImportItemEntity,
  CartImportRepository,
  CartImportWithItems,
  CreateCartImportInput,
  CreateFridgeScanInput,
  CreateIngredientInput,
  FridgeScanEntity,
  FridgeScanItemEntity,
  FridgeScanRepository,
  FridgeScanWithItems,
  IngredientEntity,
  IngredientRepository,
  RecipeCompletionEntity,
  RecipeCompletionRepository,
  Repositories,
  UpdateIngredientPatch,
} from '../repository.js';

interface UserBucket {
  ingredients: IngredientEntity[];
  scans: FridgeScanEntity[];
  scanItems: FridgeScanItemEntity[];
  cartImports: CartImportEntity[];
  cartImportItems: CartImportItemEntity[];
  completions: RecipeCompletionEntity[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function createSeedIngredients(userId: string): IngredientEntity[] {
  const baseMs = Date.now();
  const today = todayKst(new Date(baseMs));
  return INITIAL_FRIDGE_SEED.map((seed, index) => {
    const createdAt = new Date(baseMs - 60_000 + index).toISOString();
    return {
      id: randomUUID(),
      userId,
      name: seed.name,
      amount: seed.amount,
      unit: seed.unit,
      expiresOn: seed.dDay != null ? addDays(today, seed.dDay) : null,
      status: 'ACTIVE' as const,
      deletedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
  });
}

export class InMemoryDatabase {
  private readonly users = new Map<string, UserBucket>();

  /** 사용자 버킷을 가져오고, 처음이면 초기 냉장고 12개를 시드한다. */
  bucket(userId: string): UserBucket {
    let existing = this.users.get(userId);
    if (!existing) {
      existing = {
        ingredients: createSeedIngredients(userId),
        scans: [],
        scanItems: [],
        cartImports: [],
        cartImportItems: [],
        completions: [],
      };
      this.users.set(userId, existing);
    }
    return existing;
  }

  /** 테스트·점검용 스냅샷 (복사본) */
  snapshot(userId: string): UserBucket {
    return structuredClone(this.bucket(userId));
  }
}

function ingredientsRepo(db: InMemoryDatabase): IngredientRepository {
  const find = (userId: string, id: string): IngredientEntity | null =>
    db.bucket(userId).ingredients.find((item) => item.id === id) ?? null;

  return {
    async listByUser(userId) {
      return db.bucket(userId).ingredients.map((item) => ({ ...item }));
    },
    async findById(userId, id) {
      const item = find(userId, id);
      return item ? { ...item } : null;
    },
    async findActiveByName(userId, name) {
      const item = db
        .bucket(userId)
        .ingredients.find((entry) => entry.status === 'ACTIVE' && entry.name === name);
      return item ? { ...item } : null;
    },
    async create(input: CreateIngredientInput) {
      const createdAt = input.createdAt ?? nowIso();
      const entity: IngredientEntity = {
        id: randomUUID(),
        userId: input.userId,
        name: input.name,
        amount: input.amount,
        unit: input.unit,
        expiresOn: input.expiresOn,
        status: 'ACTIVE',
        deletedAt: null,
        createdAt,
        updatedAt: createdAt,
      };
      db.bucket(input.userId).ingredients.push(entity);
      return { ...entity };
    },
    async update(userId, id, patch: UpdateIngredientPatch) {
      const bucket = db.bucket(userId);
      const index = bucket.ingredients.findIndex((item) => item.id === id);
      if (index < 0) throw notFound('INGREDIENT_NOT_FOUND', '재료를 찾을 수 없습니다.', { id });
      const updated: IngredientEntity = { ...bucket.ingredients[index]!, ...patch, updatedAt: nowIso() };
      bucket.ingredients[index] = updated;
      return { ...updated };
    },
  };
}

function fridgeScansRepo(db: InMemoryDatabase): FridgeScanRepository {
  const findScan = (userId: string, scanId: string): FridgeScanEntity | null =>
    db.bucket(userId).scans.find((scan) => scan.id === scanId && scan.userId === userId) ?? null;

  const withItems = (scan: FridgeScanEntity): FridgeScanWithItems => {
    const items = db
      .bucket(scan.userId)
      .scanItems.filter((item) => item.scanId === scan.id)
      .map((item) => ({ ...item }));
    return { scan: { ...scan }, items };
  };

  const requireScan = (userId: string, scanId: string): FridgeScanEntity => {
    const scan = findScan(userId, scanId);
    if (!scan) {
      throw notFound('FRIDGE_SCAN_NOT_FOUND', '냉장고 촬영 분석 결과를 찾을 수 없습니다.', {
        scan_id: scanId,
      });
    }
    return scan;
  };

  return {
    async create(input: CreateFridgeScanInput) {
      const bucket = db.bucket(input.userId);
      const baseMs = Date.now();
      const createdAt = new Date(baseMs).toISOString();
      const scan: FridgeScanEntity = {
        id: randomUUID(),
        userId: input.userId,
        source: input.source,
        photoCount: input.photoCount,
        visionProvider: input.visionProvider,
        status: 'ANALYZED',
        originalDestroyedAt: input.originalDestroyedAt,
        committedAt: null,
        createdAt,
        updatedAt: createdAt,
      };
      bucket.scans.push(scan);
      const items: FridgeScanItemEntity[] = input.items.map((item, index) => {
        const itemCreatedAt = new Date(baseMs + index).toISOString();
        return {
          id: randomUUID(),
          scanId: scan.id,
          name: item.name,
          amount: item.amount,
          unit: item.unit,
          needsReview: item.needsReview,
          origin: 'VISION',
          status: 'ACTIVE',
          deletedAt: null,
          createdAt: itemCreatedAt,
          updatedAt: itemCreatedAt,
        };
      });
      bucket.scanItems.push(...items);
      return withItems(scan);
    },

    async findById(userId, scanId) {
      const scan = findScan(userId, scanId);
      return scan ? withItems(scan) : null;
    },

    async updateItem(userId, scanId, itemId, patch) {
      const scan = requireScan(userId, scanId);
      const bucket = db.bucket(userId);
      const index = bucket.scanItems.findIndex(
        (item) => item.id === itemId && item.scanId === scanId,
      );
      if (index < 0) {
        throw notFound('FRIDGE_SCAN_ITEM_NOT_FOUND', '인식된 재료 항목을 찾을 수 없습니다.', {
          scan_id: scanId,
          item_id: itemId,
        });
      }
      bucket.scanItems[index] = {
        ...bucket.scanItems[index]!,
        ...patch,
        updatedAt: nowIso(),
      };
      scan.updatedAt = nowIso();
      return withItems(scan);
    },

    async addItem(userId, scanId, input) {
      const scan = requireScan(userId, scanId);
      const bucket = db.bucket(userId);
      const createdAt = nowIso();
      bucket.scanItems.push({
        id: randomUUID(),
        scanId,
        name: input.name,
        amount: input.amount,
        unit: input.unit,
        needsReview: input.needsReview,
        origin: 'MANUAL',
        status: 'ACTIVE',
        deletedAt: null,
        createdAt,
        updatedAt: createdAt,
      });
      scan.updatedAt = createdAt;
      return withItems(scan);
    },

    async markCommitted(userId, scanId, committedAt) {
      const scan = requireScan(userId, scanId);
      scan.status = 'COMMITTED';
      scan.committedAt = committedAt;
      scan.updatedAt = committedAt;
      return withItems(scan);
    },
  };
}

function cartImportsRepo(db: InMemoryDatabase): CartImportRepository {
  const findImport = (userId: string, importId: string): CartImportEntity | null =>
    db
      .bucket(userId)
      .cartImports.find((entry) => entry.id === importId && entry.userId === userId) ?? null;

  const withItems = (cartImport: CartImportEntity): CartImportWithItems => {
    const items = db
      .bucket(cartImport.userId)
      .cartImportItems.filter((item) => item.importId === cartImport.id)
      .map((item) => ({ ...item }));
    return { cartImport: { ...cartImport }, items };
  };

  const requireImport = (userId: string, importId: string): CartImportEntity => {
    const cartImport = findImport(userId, importId);
    if (!cartImport) {
      throw notFound('CART_IMPORT_NOT_FOUND', '장바구니 분석 결과를 찾을 수 없습니다.', {
        import_id: importId,
      });
    }
    return cartImport;
  };

  return {
    async create(input: CreateCartImportInput) {
      const bucket = db.bucket(input.userId);
      const baseMs = Date.now();
      const createdAt = new Date(baseMs).toISOString();
      const cartImport: CartImportEntity = {
        id: randomUUID(),
        userId: input.userId,
        source: input.source,
        mall: input.mall,
        status: 'ANALYZED',
        originalDestroyedAt: input.originalDestroyedAt,
        committedAt: null,
        createdAt,
        updatedAt: createdAt,
      };
      bucket.cartImports.push(cartImport);
      const items: CartImportItemEntity[] = input.items.map((item, index) => {
        const itemCreatedAt = new Date(baseMs + index).toISOString();
        return {
          id: randomUUID(),
          importId: cartImport.id,
          productName: item.productName,
          mappedName: item.mappedName,
          isFoodIngredient: item.isFoodIngredient,
          addAmount: item.addAmount,
          addUnit: item.addUnit,
          status: 'ACTIVE',
          deletedAt: null,
          createdAt: itemCreatedAt,
          updatedAt: itemCreatedAt,
        };
      });
      bucket.cartImportItems.push(...items);
      return withItems(cartImport);
    },

    async findById(userId, importId) {
      const cartImport = findImport(userId, importId);
      return cartImport ? withItems(cartImport) : null;
    },

    async updateItem(userId, importId, itemId, patch) {
      const cartImport = requireImport(userId, importId);
      const bucket = db.bucket(userId);
      const index = bucket.cartImportItems.findIndex(
        (item) => item.id === itemId && item.importId === importId,
      );
      if (index < 0) {
        throw notFound('CART_IMPORT_ITEM_NOT_FOUND', '장바구니 상품 항목을 찾을 수 없습니다.', {
          import_id: importId,
          item_id: itemId,
        });
      }
      bucket.cartImportItems[index] = {
        ...bucket.cartImportItems[index]!,
        ...patch,
        updatedAt: nowIso(),
      };
      cartImport.updatedAt = nowIso();
      return withItems(cartImport);
    },

    async markCommitted(userId, importId, committedAt) {
      const cartImport = requireImport(userId, importId);
      cartImport.status = 'COMMITTED';
      cartImport.committedAt = committedAt;
      cartImport.updatedAt = committedAt;
      return withItems(cartImport);
    },
  };
}

function completionsRepo(db: InMemoryDatabase): RecipeCompletionRepository {
  return {
    async record(input) {
      const entity: RecipeCompletionEntity = {
        id: randomUUID(),
        userId: input.userId,
        recipeId: input.recipeId,
        usedIngredients: input.usedIngredients,
        createdAt: nowIso(),
      };
      db.bucket(input.userId).completions.push(entity);
      return { ...entity };
    },
    async listByUser(userId) {
      return db.bucket(userId).completions.map((entry) => ({ ...entry }));
    },
  };
}

export function createInMemoryRepositories(db: InMemoryDatabase = new InMemoryDatabase()): Repositories {
  return {
    ingredients: ingredientsRepo(db),
    fridgeScans: fridgeScansRepo(db),
    cartImports: cartImportsRepo(db),
    completions: completionsRepo(db),
  };
}
