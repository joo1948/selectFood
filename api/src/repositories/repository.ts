/**
 * 저장소 인터페이스
 * - 서비스 계층은 이 인터페이스에만 의존한다.
 * - 기본 구현은 인메모리(`in-memory/`)이며, `supabase/migrations/0001_init.sql` 스키마에 맞춰
 *   PostgreSQL/Supabase 구현체로 교체할 수 있다.
 */

export type EntityStatus = 'ACTIVE' | 'DELETED';
export type FridgeScanStatus = 'ANALYZED' | 'COMMITTED';
export type CartImportStatus = 'ANALYZED' | 'COMMITTED';
export type FridgeScanSource = 'camera' | 'gallery';
export type CartImportSource = 'capture' | 'share_text';
export type FridgeScanItemOrigin = 'VISION' | 'MANUAL';

export interface IngredientEntity {
  id: string;
  userId: string;
  name: string;
  amount: number;
  unit: string;
  /** `YYYY-MM-DD` (KST), 없으면 null */
  expiresOn: string | null;
  status: EntityStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FridgeScanEntity {
  id: string;
  userId: string;
  source: FridgeScanSource;
  photoCount: number;
  visionProvider: string;
  status: FridgeScanStatus;
  /** 원본 이미지 버퍼를 파기한 시각. 원본은 어디에도 저장하지 않는다. */
  originalDestroyedAt: string;
  committedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface FridgeScanItemEntity {
  id: string;
  scanId: string;
  name: string;
  amount: number;
  unit: string;
  needsReview: boolean;
  origin: FridgeScanItemOrigin;
  status: EntityStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CartImportEntity {
  id: string;
  userId: string;
  source: CartImportSource;
  mall: string | null;
  status: CartImportStatus;
  /** 캡처 이미지 버퍼(또는 공유 텍스트 원문)를 파기한 시각 */
  originalDestroyedAt: string;
  committedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CartImportItemEntity {
  id: string;
  importId: string;
  productName: string;
  mappedName: string | null;
  isFoodIngredient: boolean;
  addAmount: number;
  addUnit: string | null;
  status: EntityStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeCompletionEntity {
  id: string;
  userId: string;
  recipeId: string;
  usedIngredients: Array<{ name: string; amount: number; unit: string }>;
  createdAt: string;
}

export interface CreateIngredientInput {
  userId: string;
  name: string;
  amount: number;
  unit: string;
  expiresOn: string | null;
  createdAt?: string;
}

export type UpdateIngredientPatch = Partial<
  Pick<IngredientEntity, 'name' | 'amount' | 'unit' | 'expiresOn' | 'status' | 'deletedAt'>
>;

export interface IngredientRepository {
  listByUser(userId: string): Promise<IngredientEntity[]>;
  findById(userId: string, id: string): Promise<IngredientEntity | null>;
  findActiveByName(userId: string, name: string): Promise<IngredientEntity | null>;
  create(input: CreateIngredientInput): Promise<IngredientEntity>;
  update(userId: string, id: string, patch: UpdateIngredientPatch): Promise<IngredientEntity>;
}

export interface CreateFridgeScanInput {
  userId: string;
  source: FridgeScanSource;
  photoCount: number;
  visionProvider: string;
  originalDestroyedAt: string;
  items: Array<{ name: string; amount: number; unit: string; needsReview: boolean }>;
}

export interface FridgeScanWithItems {
  scan: FridgeScanEntity;
  items: FridgeScanItemEntity[];
}

export interface FridgeScanRepository {
  create(input: CreateFridgeScanInput): Promise<FridgeScanWithItems>;
  findById(userId: string, scanId: string): Promise<FridgeScanWithItems | null>;
  updateItem(
    userId: string,
    scanId: string,
    itemId: string,
    patch: Partial<
      Pick<FridgeScanItemEntity, 'name' | 'amount' | 'unit' | 'needsReview' | 'status' | 'deletedAt'>
    >,
  ): Promise<FridgeScanWithItems>;
  addItem(
    userId: string,
    scanId: string,
    input: { name: string; amount: number; unit: string; needsReview: boolean },
  ): Promise<FridgeScanWithItems>;
  markCommitted(userId: string, scanId: string, committedAt: string): Promise<FridgeScanWithItems>;
}

export interface CreateCartImportInput {
  userId: string;
  source: CartImportSource;
  mall: string | null;
  originalDestroyedAt: string;
  items: Array<{
    productName: string;
    mappedName: string | null;
    isFoodIngredient: boolean;
    addAmount: number;
    addUnit: string | null;
  }>;
}

export interface CartImportWithItems {
  cartImport: CartImportEntity;
  items: CartImportItemEntity[];
}

export interface CartImportRepository {
  create(input: CreateCartImportInput): Promise<CartImportWithItems>;
  findById(userId: string, importId: string): Promise<CartImportWithItems | null>;
  updateItem(
    userId: string,
    importId: string,
    itemId: string,
    patch: Partial<
      Pick<
        CartImportItemEntity,
        'mappedName' | 'isFoodIngredient' | 'addAmount' | 'addUnit' | 'status' | 'deletedAt'
      >
    >,
  ): Promise<CartImportWithItems>;
  markCommitted(userId: string, importId: string, committedAt: string): Promise<CartImportWithItems>;
}

export interface RecipeCompletionRepository {
  record(input: {
    userId: string;
    recipeId: string;
    usedIngredients: Array<{ name: string; amount: number; unit: string }>;
  }): Promise<RecipeCompletionEntity>;
  listByUser(userId: string): Promise<RecipeCompletionEntity[]>;
}

export interface Repositories {
  ingredients: IngredientRepository;
  fridgeScans: FridgeScanRepository;
  cartImports: CartImportRepository;
  completions: RecipeCompletionRepository;
}
