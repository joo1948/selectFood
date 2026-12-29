-- =============================================================================
-- selectFood-api · 0001_init.sql
-- 음식추천기(selectFood) 백엔드 API — Supabase(PostgreSQL 15+) 초기 스키마
--
-- 원칙
--  - 모든 테이블: id uuid PK(gen_random_uuid()), created_at · updated_at(timestamptz, ISO-8601 UTC 저장),
--    snake_case 컬럼, enum/check 제약, 소프트 삭제(status = 'DELETED', deleted_at).
--  - 원본 이미지(캡처·촬영)는 메모리 버퍼로만 처리 후 즉시 파기한다.
--    → 어떤 테이블에도 이미지 바이너리 / base64 / 원본 URL / Storage 경로 컬럼을 두지 않는다.
--    → `original_destroyed_at`(파기 시각)만 기록한다.
--  - 모든 테이블에 RLS 활성화(심층 방어). 서버는 service role 로 접근하되 앱에서 소유자(user_id)를 재검증한다.
--  - 레시피 카탈로그(9개)는 코드 시드(src/repositories/data/seed.ts)로 두며, 완료 이력만 남긴다.
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- enum 타입
-- ---------------------------------------------------------------------------
create type public.entity_status as enum ('ACTIVE', 'DELETED');

-- selectFood helpers.js COUNT_UNITS(개·모·단·통·팩·봉·입·대·포기·큰술) + 중량/부피(g·ml)
create type public.ingredient_unit as enum (
  '개', '모', '단', '통', '팩', '봉', '입', '대', '포기', '큰술', 'g', 'ml'
);

create type public.fridge_scan_source as enum ('camera', 'gallery');
create type public.fridge_scan_status as enum ('ANALYZED', 'COMMITTED');
create type public.fridge_scan_item_origin as enum ('VISION', 'MANUAL');
create type public.cart_import_source as enum ('capture', 'share_text');
create type public.cart_import_status as enum ('ANALYZED', 'COMMITTED');

-- ---------------------------------------------------------------------------
-- updated_at 자동 갱신 트리거 함수
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1) ingredients — 내 냉장고 재료 (01 내 냉장고)
-- ---------------------------------------------------------------------------
create table public.ingredients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  amount numeric(10, 2) not null check (amount > 0),
  unit public.ingredient_unit not null,
  expires_on date null,
  status public.entity_status not null default 'ACTIVE',
  deleted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ingredients_soft_delete_check check ((status = 'DELETED') = (deleted_at is not null))
);

comment on table public.ingredients is
  '내 냉장고 재료. 유통기한 임박(EXPIRING_DAYS=3)은 expires_on 과 KST 오늘 날짜로 계산한다.';
comment on column public.ingredients.expires_on is '유통기한 YYYY-MM-DD (KST 해석). 미입력이면 null.';
comment on column public.ingredients.status is 'ACTIVE | DELETED (소프트 삭제). 요리 완료로 0 이하가 되면 DELETED + deleted_at.';

-- 같은 사용자 안에서 활성 재료 이름은 유일 (이름으로 레시피를 매칭하므로 중복 금지)
create unique index ingredients_active_name_uq
  on public.ingredients (user_id, name)
  where status = 'ACTIVE';

-- 목록 정렬(커서 페이지네이션): expires_on ASC NULLS LAST, created_at ASC, id ASC
create index ingredients_user_expiry_idx
  on public.ingredients (user_id, status, expires_on asc nulls last, created_at asc, id asc);

create trigger ingredients_set_updated_at
  before update on public.ingredients
  for each row execute function public.set_updated_at();

alter table public.ingredients enable row level security;

create policy ingredients_owner_all
  on public.ingredients
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 2) fridge_scans — 냉장고 촬영 분석 요청 (02 카메라 촬영 → 03 인식 결과 확인)
-- ---------------------------------------------------------------------------
create table public.fridge_scans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source public.fridge_scan_source not null default 'camera',
  photo_count smallint not null check (photo_count between 1 and 4),
  vision_provider text not null default 'mock' check (char_length(btrim(vision_provider)) between 1 and 30),
  status public.fridge_scan_status not null default 'ANALYZED',
  -- 원본 이미지 버퍼를 파기한 시각. 원본은 디스크·Storage·로그 어디에도 저장하지 않는다.
  original_destroyed_at timestamptz not null,
  committed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fridge_scans_commit_check check ((status = 'COMMITTED') = (committed_at is not null))
);

comment on table public.fridge_scans is
  '냉장고 촬영 분석 요청. 이미지 바이너리·base64·원본 URL 컬럼 없음(금지). original_destroyed_at 만 기록.';
comment on column public.fridge_scans.original_destroyed_at is '업로드 이미지 버퍼를 0으로 덮어 파기한 시각 (ISO-8601 UTC)';
comment on column public.fridge_scans.committed_at is '"내 냉장고에 저장"(commit) 시각. COMMITTED 이면 null 아님.';

create index fridge_scans_user_created_idx
  on public.fridge_scans (user_id, created_at desc, id desc);

create trigger fridge_scans_set_updated_at
  before update on public.fridge_scans
  for each row execute function public.set_updated_at();

alter table public.fridge_scans enable row level security;

create policy fridge_scans_owner_all
  on public.fridge_scans
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3) fridge_scan_items — 인식된 재료 항목 (03 인식 결과 확인)
-- ---------------------------------------------------------------------------
create table public.fridge_scan_items (
  id uuid primary key default gen_random_uuid(),
  scan_id uuid not null references public.fridge_scans (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  amount numeric(10, 2) not null check (amount > 0),
  unit public.ingredient_unit not null,
  needs_review boolean not null default false,
  origin public.fridge_scan_item_origin not null default 'VISION',
  status public.entity_status not null default 'ACTIVE',
  deleted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fridge_scan_items_soft_delete_check check ((status = 'DELETED') = (deleted_at is not null))
);

comment on table public.fridge_scan_items is
  '냉장고 사진 인식 결과의 재료 항목. needs_review=true(프론트 "확인 필요": 김치·버섯)는 사용자가 고치면 false.';
comment on column public.fridge_scan_items.origin is 'VISION: 비전 인식 결과 | MANUAL: 사용자가 직접 추가';

create index fridge_scan_items_scan_created_idx
  on public.fridge_scan_items (scan_id, created_at asc, id asc);

create trigger fridge_scan_items_set_updated_at
  before update on public.fridge_scan_items
  for each row execute function public.set_updated_at();

alter table public.fridge_scan_items enable row level security;

create policy fridge_scan_items_owner_all
  on public.fridge_scan_items
  for all
  to authenticated
  using (
    exists (
      select 1 from public.fridge_scans s
      where s.id = fridge_scan_items.scan_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.fridge_scans s
      where s.id = fridge_scan_items.scan_id and s.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 4) cart_imports — 쇼핑 주문내역·장바구니 분석 (07 장보기 → 08 장바구니 분석 결과 → 09 구매 후 추천)
-- ---------------------------------------------------------------------------
create table public.cart_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source public.cart_import_source not null,
  mall text null check (mall is null or mall in ('쿠팡', '마켓컬리', 'G마켓', '기타 쇼핑몰')),
  status public.cart_import_status not null default 'ANALYZED',
  -- 캡처 이미지 버퍼(또는 공유 텍스트 원문)를 파기한 시각. 원본은 저장하지 않는다.
  original_destroyed_at timestamptz not null,
  committed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cart_imports_commit_check check ((status = 'COMMITTED') = (committed_at is not null))
);

comment on table public.cart_imports is
  '장바구니·주문내역 캡처/공유 텍스트 분석 요청. 캡처 이미지·원문 텍스트·URL 컬럼 없음(금지).';
comment on column public.cart_imports.original_destroyed_at is '캡처 이미지 버퍼(또는 공유 텍스트 원문)를 파기한 시각';

create index cart_imports_user_created_idx
  on public.cart_imports (user_id, created_at desc, id desc);

create trigger cart_imports_set_updated_at
  before update on public.cart_imports
  for each row execute function public.set_updated_at();

alter table public.cart_imports enable row level security;

create policy cart_imports_owner_all
  on public.cart_imports
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 5) cart_import_items — 상품 → 재료 매핑 (08 장바구니 분석 결과)
-- ---------------------------------------------------------------------------
create table public.cart_import_items (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.cart_imports (id) on delete cascade,
  product_name text not null check (char_length(btrim(product_name)) between 1 and 120),
  -- 식재료가 아닌 상품(is_food_ingredient=false)이어도 이전 매핑 이름은 보존해 되돌리기 쉽게 둔다.
  mapped_name text null check (mapped_name is null or char_length(btrim(mapped_name)) between 1 and 50),
  is_food_ingredient boolean not null default false,
  add_amount numeric(10, 2) not null default 0 check (add_amount >= 0),
  add_unit public.ingredient_unit null,
  status public.entity_status not null default 'ACTIVE',
  deleted_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cart_import_items_soft_delete_check check ((status = 'DELETED') = (deleted_at is not null)),
  constraint cart_import_items_food_check check (
    is_food_ingredient = false
    or (mapped_name is not null and add_amount > 0 and add_unit is not null)
  )
);

comment on table public.cart_import_items is
  '장바구니 상품 6개 → 식재료 5개 매핑. 식재료이면 mapped_name·add_amount(>0)·add_unit 이 모두 있어야 한다.';
comment on column public.cart_import_items.add_amount is '구매 후 냉장고에 더할 수량 (기존 재료는 합산, 없으면 신규 추가)';

create index cart_import_items_import_created_idx
  on public.cart_import_items (import_id, created_at asc, id asc);

create trigger cart_import_items_set_updated_at
  before update on public.cart_import_items
  for each row execute function public.set_updated_at();

alter table public.cart_import_items enable row level security;

create policy cart_import_items_owner_all
  on public.cart_import_items
  for all
  to authenticated
  using (
    exists (
      select 1 from public.cart_imports c
      where c.id = cart_import_items.import_id and c.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.cart_imports c
      where c.id = cart_import_items.import_id and c.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- 6) recipe_completions — "요리 완료 · 쓴 재료 빼기" 이력 (06 레시피 상세 → 01)
-- ---------------------------------------------------------------------------
create table public.recipe_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- 레시피 카탈로그(9개)는 코드 시드가 원본. 형식만 검증한다. (예: tofu-kimchi)
  recipe_id text not null check (recipe_id ~ '^[a-z0-9-]{1,64}$'),
  -- 차감한 재료 스냅샷: [{ "name": "돼지고기", "amount": 150, "unit": "g" }, ...]
  used_ingredients jsonb not null default '[]'::jsonb check (jsonb_typeof(used_ingredients) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.recipe_completions is
  '요리 완료 이력. 완료 시 ingredients 의 수량을 차감(0 이하면 소프트 삭제)하고 사용 재료를 스냅샷으로 남긴다.';

create index recipe_completions_user_created_idx
  on public.recipe_completions (user_id, created_at desc, id desc);

create trigger recipe_completions_set_updated_at
  before update on public.recipe_completions
  for each row execute function public.set_updated_at();

alter table public.recipe_completions enable row level security;

create policy recipe_completions_owner_all
  on public.recipe_completions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 검증용 참고 쿼리 (배포 점검 시 수동 실행)
--   -- 1) 원본 이미지 컬럼이 없는지: 아래 결과가 0건이어야 한다.
--   select table_name, column_name from information_schema.columns
--    where table_schema = 'public'
--      and (column_name ~ '(image|base64|photo_url|storage_path|original_url)')
--      and column_name <> 'photo_count';
--   -- 2) RLS 가 모든 public 테이블에 켜져 있는지: 아래 결과가 0건이어야 한다.
--   select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity = false;
-- ---------------------------------------------------------------------------
