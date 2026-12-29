# 🍽️ selectFood API — 음식추천기 백엔드

> 피그마 **`음식추천기 UI 프로토타입` 9개 화면(01~09)** 과 `work/selectFood` 프론트엔드의 데이터·계산 규칙을 그대로 옮긴 **백엔드 API 서버**입니다.
> `After-School-DJ/API` 레포의 구조·컨벤션(`/v1` 경로, `snake_case`, `{ data }` / `{ error: { code, message, details } }` 봉투, 커서 페이지네이션, 메모리 버퍼 업로드 후 즉시 파기, Supabase RLS 마이그레이션)을 따랐습니다.

- **스택**: Node 22+ · TypeScript · **Fastify 5** · **Zod 4** 스키마 검증 · **Supabase(PostgreSQL 15+)** 마이그레이션 SQL
- **로컬 실행**: DB·키 없이 바로 동작합니다. 인메모리 저장소 + 시드 데이터(초기 냉장고 12개)가 기본 연결됩니다.
- **원본 이미지 처리**: 촬영·캡처 이미지는 **메모리 버퍼로만** 수신·분석 후 즉시 0으로 덮어 파기하고, DB·응답에는 `original_destroyed_at` 시각만 남깁니다.

---

## 1. 빠른 시작

**요구 사항**: Node.js 22 이상, npm

```bash
cd work/selectFood-api
npm install

npm run dev        # 개발 서버 (tsx watch) → http://localhost:3000
npm run typecheck  # tsc --noEmit (src + tests)
npm run build      # tsc -p tsconfig.build.json → dist/
npm start          # node dist/server.js (빌드 결과 실행)
npm test           # Node test runner + tsx — Fastify inject() 기반 계약·E2E 테스트
```

확인:

```bash
curl http://localhost:3000/health
# {"data":{"status":"ok","app_name":"selectFood"}}

curl http://localhost:3000/v1/meta/app-config
curl "http://localhost:3000/v1/ingredients?limit=5"
curl "http://localhost:3000/v1/recipes?tab=ready"
```

- `AUTH_MODE=demo`(개발·테스트 기본)에서는 `Authorization` 헤더 없이 **데모 사용자**로 동작합니다. 클라이언트가 보낸 `user_id` 는 무시합니다.
- `AUTH_MODE=supabase`(운영 기본)에서는 `Authorization: Bearer <Supabase JWT>` 가 필수이며 Supabase Auth `/auth/v1/user` 로 검증합니다.

---

## 2. 환경 변수

`.env.example` 을 `.env` 로 복사해 로컬에서만 값을 채웁니다. **실제 비밀값은 커밋하지 않습니다.**

| 변수 | 설명 | 기본값 |
| --- | --- | --- |
| `APP_NAME` | 서비스 표시 이름 (응답·문구) | `selectFood` |
| `PORT` / `HOST` | HTTP 서버 포트·바인드 호스트 | `3000` / `0.0.0.0` |
| `NODE_ENV` | 실행 환경 | `development` |
| `LOG_LEVEL` | 로그 레벨 (`silent` 면 로그 끔) | `info` (`test` 는 `silent`) |
| `AUTH_MODE` | `demo` \| `supabase` | 개발·테스트 `demo`, 운영 `supabase` |
| `DEMO_USER_ID` | demo 모드에서 쓸 사용자 UUID | `00000000-0000-4000-8000-000000000001` |
| `CORS_ORIGINS` | 허용 origin (쉼표 구분, `*` 전체) | `*` |
| `DATABASE_URL` | PostgreSQL 연결 문자열 (서버 전용) | 없음 |
| `SUPABASE_URL` | Supabase 프로젝트 URL (서버 전용) | 없음 |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (서버 전용, 노출 금지) | 없음 |
| `VISION_PROVIDER` | `mock` \| `openai` | `mock` |
| `OPENAI_VISION_MODEL` | OpenAI 비전 모델 | `gpt-4o-mini` |
| `OPENAI_API_KEY` | LLM/비전 API 키 (서버 전용, 노출 금지) | 없음 |

> `LOG_LEVEL` 로깅 시 `req.headers.authorization`, `cookie` 는 `[REDACTED]` 로 마스킹합니다. 요청 본문·업로드 버퍼·API 키는 로그에 남지 않습니다.

---

## 3. API 계약 규칙

| 항목 | 규칙 |
| --- | --- |
| 헬스 체크 | `GET /health` → `{ "data": { "status": "ok", "app_name": "selectFood" } }` |
| 업무 경로 | 모두 `/v1/...` |
| JSON 필드 | **`snake_case`** |
| 성공 응답 | `{ "data": ... }` |
| 목록 응답 | `{ "data": [...], "next_cursor": string \| null }` (+ 화면에 필요한 `summary` / `counts` 같은 보조 필드) |
| 오류 응답 | `{ "error": { "code": string, "message": string, "details": unknown } }` |
| 날짜 | `YYYY-MM-DD` (**KST** 기준 해석) — 예: `expires_on` |
| 시각 | **ISO-8601 UTC** — 예: `2026-12-29T14:05:51.157Z` |
| 커서 페이지네이션 | `?cursor=<opaque>&limit=<1..50>` · 기본 **20**, 최대 **50** · **`offset` 금지**(`offset`/`page` 가 오면 `400 INVALID_QUERY`) |
| 소프트 삭제 | `status = 'DELETED'` + `deleted_at` (행은 남기되 목록·추천 계산에서 제외) |
| 인증 | 서버가 사용자를 판단. 클라이언트 `user_id` 는 절대 신뢰하지 않음(본문의 알 수 없는 필드는 무시) |
| 업로드 | 멀티파트 이미지(JPEG·PNG·WEBP·HEIC)는 **메모리 버퍼로만** 처리 후 즉시 파기, `original_destroyed_at` 반환·저장 |

### 오류 코드

| HTTP | code | 상황 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Zod 스키마 검증 실패 (`details.issues[]`), 잘못된 JSON·cursor |
| 400 | `INVALID_QUERY` | `offset`·`page` 등 금지 파라미터 |
| 401 | `UNAUTHORIZED` | 토큰 없음·무효 (supabase 모드) |
| 404 | `NOT_FOUND` | 없는 경로 |
| 404 | `INGREDIENT_NOT_FOUND` · `FRIDGE_SCAN_NOT_FOUND` · `FRIDGE_SCAN_ITEM_NOT_FOUND` · `RECIPE_NOT_FOUND` · `CART_IMPORT_NOT_FOUND` · `CART_IMPORT_ITEM_NOT_FOUND` | 없는 리소스 |
| 409 | `INGREDIENT_ALREADY_EXISTS` | 같은 이름의 활성 재료가 이미 있음 |
| 409 | `FRIDGE_SCAN_ALREADY_COMMITTED` · `CART_IMPORT_ALREADY_COMMITTED` | 이미 저장·구매 반영한 분석 결과를 다시 수정/저장 |
| 413 | `PAYLOAD_TOO_LARGE` | 이미지 크기 초과 (파일당 10MB·전체 20MB, JSON 본문 1MB) |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 지원하지 않는 Content-Type·이미지 형식 |
| 422 | `RECIPE_NOT_COOKABLE` | 재료가 부족해 완료할 수 없음 (`details.missing_ingredients`) |
| 422 | `NO_SCAN_ITEMS_TO_COMMIT` · `NO_FOOD_INGREDIENTS` | 저장·반영할 항목이 없음 |
| 422 | `MAPPED_NAME_REQUIRED` · `ADD_AMOUNT_REQUIRED` | 식재료로 바꿀 때 이름 / 수량·단위가 없음 |
| 422 | `TOO_MANY_FILES` · `NO_INGREDIENTS_RECOGNIZED` · `EMPTY_CART` · `EMPTY_CART_TEXT` · `TOO_MANY_CART_ITEMS` | 업로드 장수 초과·인식 실패·빈 텍스트 등 |
| 502/503 | `VISION_UPSTREAM_ERROR` · `VISION_NOT_CONFIGURED` · `AUTH_NOT_CONFIGURED` | 외부 연동 오류·설정 누락 (fail-closed) |
| 500 | `INTERNAL_ERROR` | 내부 오류 (메시지·본문은 노출하지 않음) |

---

## 4. 엔드포인트 명세

### 4.0 헬스·메타

| 메서드 | 경로 | 인증 | 설명 |
| --- | --- | --- | --- |
| GET | `/health` | 불요 | `{ data: { status: "ok", app_name } }` |
| GET | `/v1/meta/app-config` | 불요 | 앱 이름, 필터 4종(`filters[].id/label/tag`), `supported_units`, `count_units`, `recipe_tabs`, `shopping_malls`, `uploads`, `pagination`, `expiring_days_threshold: 3`, `auth_mode`, `vision_provider` |

### 4.1 기능 1 · 냉장고 & 촬영 재료 인식 `01 → 02 → 03 → 01`

#### `GET /v1/ingredients`
냉장고 재료 목록 (커서 페이지네이션, 활성 재료만).

- 쿼리: `cursor?`, `limit?`(1~50, 기본 20), `expiring_soon?`(`true` → 유통기한 임박만: `d_day <= 3`)
- 정렬: 유통기한 있는 재료 먼저 오름차순(D-1 → D-2 → …) → `created_at` → `id` (프론트 `splitFridge` 와 동일)
- 응답:
```json
{
  "data": [
    {
      "id": "…uuid…", "name": "우유", "amount": 1, "unit": "팩",
      "expires_on": "2026-12-30", "d_day": 1, "is_expiring_soon": true,
      "status": "ACTIVE", "created_at": "…Z", "updated_at": "…Z", "deleted_at": null
    }
  ],
  "next_cursor": null,
  "summary": {
    "total_count": 12, "expiring_soon_count": 2, "cookable_recipe_count": 5,
    "recipe_counts": { "ready": 5, "almost": 4 }
  }
}
```
> `summary` 는 필터(`expiring_soon`)와 무관하게 **냉장고 전체 기준**입니다. 01 화면의 "지금 만들 수 있는 요리 5개 · 재료 12개 · 유통기한 임박 2개"에 그대로 대응합니다.

#### `POST /v1/ingredients`
재료 직접 추가. 본문 `{ name, amount, unit, expires_on? }` → `201 { data: ingredient, summary }`.
- `name`: 1~50자(trim), `amount`: 0 초과 숫자, `unit`: 지원 단위, `expires_on`: `YYYY-MM-DD` 또는 `null`
- 같은 이름의 활성 재료가 있으면 `409 INGREDIENT_ALREADY_EXISTS`

#### `PATCH /v1/ingredients/:id`
`{ name?, amount?, unit?, expires_on? }` (하나 이상) → `{ data: ingredient, summary }`. `expires_on: null` 로 유통기한 삭제. 없거나 삭제된 재료 → 404.

#### `DELETE /v1/ingredients/:id`
소프트 삭제(`status='DELETED'`, `deleted_at`) → `{ data: ingredient, summary }`. 이미 삭제된 재료 → 404.

#### `POST /v1/fridge-scans`
냉장고 촬영 이미지 분석 요청. **`multipart/form-data`** 만 받습니다.

- 파일 필드: `images` (여러 장) 또는 `image` (한 장). 1~4장, JPEG/PNG/WEBP/HEIC, 파일당 10MB·전체 20MB
- 텍스트 필드: `source` = `camera`(기본) | `gallery`
- 처리: 파일을 메모리 버퍼로 읽어 비전 어댑터(기본 목)로 전달 → **분석 직후 버퍼를 0으로 덮어 파기** → `original_destroyed_at` 기록
- 응답 `201`:
```json
{
  "data": {
    "id": "…scan_id…", "status": "ANALYZED", "source": "camera", "photo_count": 2,
    "vision_provider": "mock", "original_destroyed_at": "2026-12-29T14:05:51.200Z", "committed_at": null,
    "item_count": 9, "needs_review_count": 2, "deleted_item_count": 0,
    "items": [
      { "id": "…", "name": "계란", "amount": 6, "unit": "개", "needs_review": false, "origin": "VISION", "status": "ACTIVE", "created_at": "…Z", "updated_at": "…Z" },
      { "id": "…", "name": "김치", "amount": 1, "unit": "통", "needs_review": true, "origin": "VISION", "status": "ACTIVE", "created_at": "…Z", "updated_at": "…Z" }
    ],
    "created_at": "…Z", "updated_at": "…Z"
  }
}
```
- 인식 결과 9개(목 어댑터): 계란 6개 · 우유 1팩 · 양파 2개 · 대파 1단 · 두부 1모 · 돼지고기 300g · **김치 1통(확인 필요)** · **버섯 1팩(확인 필요)** · 감자 2개
- 응답·저장소 어디에도 이미지 바이너리·base64·URL·파일명을 남기지 않습니다.

#### `GET /v1/fridge-scans/:scan_id`
분석 결과 조회(활성 항목만 `items` 에 포함, `deleted_item_count` 로 삭제 표시 수 안내).

#### `PATCH /v1/fridge-scans/:scan_id/items/:item_id`
인식 항목 수정·삭제 표시. 본문 `{ name?, amount?, unit?, needs_review?, status? }` (하나 이상).
- `name`·`amount`·`unit` 를 고치면 `needs_review` 가 자동으로 `false` (프론트 `RecognizeResult` 와 동일)
- `status: 'DELETED'` → 삭제 표시(소프트 삭제), `status: 'ACTIVE'` → 되살리기
- 응답: 갱신된 **스캔 객체**(`data` = 스캔)
- 이미 `COMMITTED` 인 스캔은 `409 FRIDGE_SCAN_ALREADY_COMMITTED`

#### `POST /v1/fridge-scans/:scan_id/items`
인식 결과에 재료 직접 추가 (+ 재료 직접 추가). 본문 `{ name, amount, unit, needs_review? }` → `201` 갱신된 스캔(`origin: 'MANUAL'`).

#### `POST /v1/fridge-scans/:scan_id/commit`
확인된 인식 결과를 내 냉장고에 저장.
- 기존 활성 재료와 이름이 같으면 **수량·단위를 인식 결과 값으로 갱신**, 없으면 새 재료로 추가 (시드의 유통기한은 유지, 신규는 유통기한 없음)
- 삭제 표시한 항목은 건너뜀
- 응답:
```json
{
  "data": {
    "scan_id": "…", "status": "COMMITTED", "committed_at": "…Z",
    "added_count": 1, "updated_count": 8, "saved_count": 9,
    "added_ingredients": [{ "ingredient_id": "…", "name": "고사리", "amount": 100, "unit": "g" }],
    "updated_ingredients": [{ "ingredient_id": "…", "name": "버섯", "previous_amount": 1, "previous_unit": "팩", "amount": 2, "unit": "팩" }],
    "scan": { "…갱신된 스캔…": true },
    "summary": { "total_count": 13, "expiring_soon_count": 2, "cookable_recipe_count": 6, "recipe_counts": { "ready": 6, "almost": 3 } },
    "recipe_counts": { "ready": 6, "almost": 3 }
  }
}
```
- 저장할 활성 항목이 없으면 `422 NO_SCAN_ITEMS_TO_COMMIT`

### 4.2 기능 2 · 만들 수 있는 요리 추천 & 레시피 상세 `04 · 05 → 06 → 01`

#### `GET /v1/recipes`
- 쿼리: `tab=ready|almost`(기본 `ready`), `tags=15분_이내,1인분,한식,다이어트`(쉼표 구분, **모두** 만족; 필터 id `time15,one,korean,diet` 도 허용), `cursor?`, `limit?`
- 응답:
```json
{
  "data": [
    {
      "id": "tofu-kimchi", "name": "두부김치", "time_minutes": 20, "difficulty": "쉬움", "servings": 2,
      "cuisine": "한식", "diet": false, "tags": ["korean"],
      "status": "possible", "possible": true, "missing_count": 0, "missing_ingredients": [],
      "expiring_ingredients_used": [
        { "ingredient_id": "…", "name": "두부", "d_day": 2, "expires_on": "2026-12-31", "amount": 1, "unit": "모" }
      ]
    }
  ],
  "next_cursor": null,
  "counts": { "ready": 5, "almost": 4 }
}
```
- `counts` 는 **현재 적용한 `tags` 필터 기준**의 바로 가능 / 거의 가능 개수입니다(탭 필터와 무관). 프론트 `RecommendScreen` 이 필터된 목록에서 개수를 세는 방식과 같습니다.
- `status`: `possible`(바로 가능) | `almost`(부족 재료 1~2개) | `far`(부족 3개 이상 — 어느 탭에도 안 나옴)
- `expiring_ingredients_used`: 그 요리에 쓰는 재료 중 유통기한 임박(`d_day <= 3`) 재료 → 04 화면의 "유통기한 임박한 두부를 써요" 문구 근거

#### `GET /v1/recipes/:id`
레시피 상세. 목록 필드 + 아래 추가:
```json
{
  "data": {
    "id": "tofu-kimchi", "name": "두부김치", "…": "목록 필드와 동일",
    "ingredients": [
      { "name": "두부", "amount": 1, "unit": "모", "optional": false, "status": "in_stock", "owned": true, "owned_ingredient_id": "…", "owned_amount": 1, "owned_unit": "모" },
      { "name": "참기름", "amount": null, "unit": null, "optional": true, "status": "optional", "owned": false, "owned_ingredient_id": null, "owned_amount": null, "owned_unit": null }
    ],
    "steps": ["두부를 끓는 물에 3분 데쳐 썰어 둔다.", "…"],
    "nutrition": null
  }
}
```
- 재료 `status`: `in_stock`(보유) · `missing`(부족) · `optional`(선택 재료 — 없어도 요리는 가능하지만 상세에서는 "부족" 표시)
- `nutrition` 은 selectFood 시드 데이터에 영양 정보가 없어 `null` 입니다(향후 확장).

#### `POST /v1/recipes/:id/complete`
`요리 완료 · 쓴 재료 빼기`.
- 가능한 요리(`possible`)만 완료 가능. 아니면 `422 RECIPE_NOT_COOKABLE` + `details.missing_ingredients`
- 차감 규칙 (`selectFood helpers.js cookRecipe` 와 동일):
  - 같은 단위 → 필요 수량만큼 차감, **개수 단위**(`개·모·단·통·팩·봉·입·대·포기·큰술`)는 최소 0.5
  - 다른 단위 → 포장 1개 차감
  - 결과가 0 이하(`<= 0.01`)면 냉장고에서 소프트 삭제
- 예) **두부김치** 완성 → 두부·김치·대파 삭제, 돼지고기 `300g → 150g` (참기름은 냉장고에 없으면 건너뜀)
- 응답:
```json
{
  "data": {
    "recipe_id": "tofu-kimchi", "recipe_name": "두부김치", "completed_at": "…Z",
    "used_ingredients": [
      { "ingredient_id": "…", "name": "두부", "previous_amount": 1, "amount_used": 1, "remaining_amount": 0, "action": "removed" },
      { "ingredient_id": "…", "name": "돼지고기", "previous_amount": 300, "amount_used": 150, "remaining_amount": 150, "action": "decreased" }
    ],
    "removed_ingredients": [{ "ingredient_id": "…", "name": "두부", "amount": 1 }],
    "updated_ingredients": [{ "ingredient_id": "…", "name": "돼지고기", "previous_amount": 300, "amount": 150 }],
    "summary": { "total_count": 9, "expiring_soon_count": 1, "cookable_recipe_count": 1, "recipe_counts": { "ready": 1, "almost": 4 } },
    "recipe_counts": { "ready": 1, "almost": 4 }
  }
}
```

### 4.3 기능 3 · 쇼핑 주문내역·장바구니 연동 `07 → 08 → 09 → 01`

#### `POST /v1/cart-imports`
두 가지 입력 중 하나:

1. **캡처 업로드** — `multipart/form-data`, 파일 필드 `image` 1장(JPEG/PNG/WEBP/HEIC, ≤10MB), 텍스트 필드 `mall?`(쿠팡·마켓컬리·G마켓·기타 쇼핑몰)
2. **공유 상품 텍스트** — `application/json` `{ "shared_text": "상품명 1\n상품명 2…", "mall"?: "쿠팡" }` (줄바꿈·쉼표로 구분, 최대 50개 상품)

- 처리: 캡처 이미지는 메모리 버퍼로만 파싱 후 즉시 파기, 공유 텍스트 원문도 저장하지 않음 → `original_destroyed_at` 기록
- 응답 `201` (목 어댑터 기준: 상품 6개 → 식재료 5개):
```json
{
  "data": {
    "id": "…import_id…", "status": "ANALYZED", "source": "share_text", "mall": "쿠팡",
    "original_destroyed_at": "…Z", "committed_at": null,
    "product_count": 6, "food_ingredient_count": 5,
    "items": [
      { "id": "…", "product_name": "국산 대파 1단", "mapped_name": "대파", "is_food_ingredient": true, "add_amount": 1, "add_unit": "단", "status": "ACTIVE", "created_at": "…Z", "updated_at": "…Z" },
      { "id": "…", "product_name": "무항생제 계란 15구", "mapped_name": "계란", "is_food_ingredient": true, "add_amount": 15, "add_unit": "개", "status": "ACTIVE", "…": "…" },
      { "id": "…", "product_name": "고사리 나물 200g", "mapped_name": "고사리", "is_food_ingredient": true, "add_amount": 200, "add_unit": "g", "…": "…" },
      { "id": "…", "product_name": "살코기 참치캔 3입", "mapped_name": "참치캔", "is_food_ingredient": true, "add_amount": 3, "add_unit": "개", "…": "…" },
      { "id": "…", "product_name": "동물성 생크림 500ml", "mapped_name": "생크림", "is_food_ingredient": true, "add_amount": 500, "add_unit": "ml", "…": "…" },
      { "id": "…", "product_name": "주방세제 리필", "mapped_name": null, "is_food_ingredient": false, "add_amount": 0, "add_unit": null, "…": "…" }
    ],
    "created_at": "…Z", "updated_at": "…Z"
  }
}
```
- 공유 텍스트 파서(목)는 키워드 규칙으로 상품명 → 재료를 매핑합니다: 대파 / 계란·달걀 / 고사리 / 참치 / 생크림·크림 (+ 상품명의 `1단·15구·200g·3입·500ml` 같은 수량), 그 외 상품(주방세제 등)은 `is_food_ingredient: false`.
- 빈 텍스트 → `422 EMPTY_CART_TEXT`, 50개 초과 → `422 TOO_MANY_CART_ITEMS`

#### `GET /v1/cart-imports/:import_id`
분석 결과 조회.

#### `PATCH /v1/cart-imports/:import_id/items/:item_id`
매핑 재료명 수정 또는 식재료 제외. 본문 `{ mapped_name?, is_food_ingredient?, add_amount?, add_unit? }` (하나 이상)
- `is_food_ingredient: false` → 제외(이전 `mapped_name`·수량·단위는 보존해 되돌리기 쉬움, 프론트 `CartAnalysis` 와 동일)
- `is_food_ingredient: true` 인데 이름이 없으면 `422 MAPPED_NAME_REQUIRED`, 수량·단위가 없으면 `422 ADD_AMOUNT_REQUIRED` (예: 주방세제를 식재료로 바꿀 때)
- 응답: 갱신된 장바구니 분석 객체. `COMMITTED` 이후 수정 → `409 CART_IMPORT_ALREADY_COMMITTED`

#### `GET /v1/cart-imports/:import_id/recommendations`
09 구매 후 추천 — 현재 냉장고 기준 실시간 계산.

```json
{
  "data": {
    "import_id": "…", "committed": false,
    "before_ready_count": 5, "after_ready_count": 7, "delta_count": 2,
    "before_almost_count": 4, "after_almost_count": 2,
    "food_ingredient_count": 5,
    "newly_cookable": [
      { "recipe_id": "pa-gaejang", "name": "파개장", "time_minutes": 40, "difficulty": "보통", "servings": 2, "supplied_by": "고사리", "message": "장바구니의 고사리로 완성" },
      { "recipe_id": "kimchi-stew", "name": "김치찌개", "time_minutes": 25, "difficulty": "쉬움", "servings": 2, "supplied_by": "참치캔", "message": "장바구니의 참치캔으로 완성" }
    ],
    "one_more_needed": [
      { "recipe_id": "mushroom-cream-pasta", "name": "버섯 크림파스타", "time_minutes": 20, "difficulty": "보통", "servings": 1, "missing_name": "파스타면", "message": "부족: 파스타면" }
    ]
  }
}
```
- 초기 냉장고 + 초기 장바구니 기준: **`+2개 · 5개에서 7개로`**, 새로 가능 = **파개장(고사리)·김치찌개(참치캔)**, 하나만 더 사면 = **버섯 크림파스타(부족: 파스타면)** — `selectFood` `getShoppingSummary` 와 정확히 같은 결과입니다.
- 매핑을 고치거나 상품을 제외하면 즉시 다시 계산됩니다.

#### `POST /v1/cart-imports/:import_id/commit`
`구매했어요 · 내 냉장고에 추가`.
- 식재료로 매핑된 항목: 이미 냉장고에 있으면 **수량 합산**, 없으면 신규 추가(유통기한 없음)
- 예) 계란 `6개 + 15개 = 21개`, 대파 `1단 + 1단 = 2단`, 고사리 200g·참치캔 3개·생크림 500ml 신규 → **냉장고 15개 · 바로 가능 7 / 거의 가능 2**
- 응답:
```json
{
  "data": {
    "import_id": "…", "status": "COMMITTED", "committed_at": "…Z",
    "purchased_item_count": 5, "added_count": 3, "updated_count": 2, "merged_count": 5,
    "added_ingredients": [{ "ingredient_id": "…", "name": "고사리", "amount": 200, "unit": "g" }],
    "updated_ingredients": [{ "ingredient_id": "…", "name": "대파", "previous_amount": 1, "added_amount": 1, "amount": 2, "unit": "단" }],
    "summary": { "total_count": 15, "expiring_soon_count": 2, "cookable_recipe_count": 7, "recipe_counts": { "ready": 7, "almost": 2 } },
    "recipe_counts": { "ready": 7, "almost": 2 }
  }
}
```
- 식재료가 하나도 없으면 `422 NO_FOOD_INGREDIENTS`

---

## 5. 피그마 9개 화면 · `work/selectFood` 정합성 메모

### 화면 ↔ API 매핑

| 화면 | 프론트 컴포넌트(`work/selectFood`) | API |
| --- | --- | --- |
| 01 내 냉장고 | `FridgeHome.jsx` | `GET /v1/ingredients` (`summary`), `PATCH/DELETE /v1/ingredients/:id` |
| 02 카메라 촬영 | `CameraScreen.jsx` | `POST /v1/fridge-scans` (multipart) |
| 03 인식 결과 확인 | `RecognizeResult.jsx` | `GET/PATCH/POST /v1/fridge-scans/:scan_id/...`, `POST .../commit` |
| 04 추천 · 바로 가능 | `RecommendScreen.jsx` (`tab=ready`) | `GET /v1/recipes?tab=ready` |
| 05 추천 · 거의 가능 | `RecommendScreen.jsx` (`tab=almost`) | `GET /v1/recipes?tab=almost` |
| 06 레시피 상세 | `RecipeDetail.jsx` | `GET /v1/recipes/:id`, `POST /v1/recipes/:id/complete` |
| 07 장보기 | `ShopHome.jsx` | `GET /v1/meta/app-config`(`shopping_malls`), `POST /v1/cart-imports` |
| 08 장바구니 분석 결과 | `CartAnalysis.jsx` | `GET /v1/cart-imports/:import_id`, `PATCH .../items/:item_id` |
| 09 구매 후 추천 | `AfterPurchase.jsx` | `GET /v1/cart-imports/:import_id/recommendations`, `POST .../commit` |

### 초기 데이터·계산 규칙 (프론트와 100% 동일)

- **초기 냉장고 12개** (`src/repositories/data/seed.ts` = `work/selectFood/src/data/appData.js` 그대로)
  우유(D-1)·두부(D-2)·계란 6개·양파 2개·대파 1단·돼지고기 300g·김치 1통·버섯 1팩·감자 2개·애호박 1개·당근 1개·양배추 1통
  → **바로 가능 5개**(두부김치·계란말이·제육볶음·양파 달걀국·감자 우유 수프), **거의 가능 4개**(파개장·김치찌개·버섯 크림파스타·두부조림)
- **유통기한 임박**: `d_day <= 3` (`EXPIRING_DAYS = 3`). 시드의 D-day 는 서버가 시드하는 시점의 KST 오늘을 기준으로 `expires_on` 날짜로 변환해 저장합니다.
- **보유 판정**: 같은 단위면 `보유 수량 ≥ 필요 수량`, 다른 단위면(대파 1단 vs 1/2대, 우유 1팩 vs 200ml) 한 포장이 있으면 충분. `optional` 재료(두부김치의 참기름)는 없어도 가능하지만 상세에서는 `optional`/부족으로 표시.
- **요리 완료 차감**: 같은 단위는 필요 수량(개수 단위 최소 0.5), 다른 단위는 포장 1개 차감, 0 이하면 삭제.
- **장바구니 합산**: 같은 재료는 수량 합산(단위는 기존 유지), 없으면 신규 추가. `is_food_ingredient=false`·이름 없는 상품은 무시.
- **구매 후 추천**: `+2개 · 5개에서 7개로`, 파개장(고사리)·김치찌개(참치캔), 버섯 크림파스타(부족: 파스타면) — `helpers.js getShoppingSummary` 를 그대로 이식해 보장합니다.

### 피그마 목업과 의도적으로 다른 부분 (selectFood README 와 동일)

1. **03 인식 결과 9번째 항목**: 목업은 8개만 보이지만 제목이 "재료 9개를 찾았어요"이므로 `감자 2개`를 9번째로 포함.
2. **09 구매 후 추천 수치**: 목업의 `+3개 · 5개에서 8개로`, `계란찜` 대신 실제 계산값 **`+2개 · 5개에서 7개로`**(파개장·김치찌개)로 표시하고, "하나만 더 사면"에는 장바구니 덕분에 부족이 2개 → 1개로 줄어든 **버섯 크림파스타(부족: 파스타면)**만 노출.
3. **04 다섯 번째 바로 가능 요리**: `감자 우유 수프`(유통기한 임박 우유 활용)로 채움.

### API 구현상의 메모

- **레시피 영양 정보**: selectFood 데이터에 없어 `nutrition: null` (향후 확장 포인트).
- **비전·장바구니 파서**: 현재 목 어댑터(`MockVisionAdapter`, `MockCartParserAdapter`). `VISION_PROVIDER=openai` + `OPENAI_API_KEY` 로 OpenAI 비전 어댑터(`OpenAiVisionAdapter`)를 쓸 수 있고, 장바구니 파서도 같은 인터페이스(`CartParserAdapter`)로 교체 가능합니다.
- **인메모리 시드**: 인메모리 모드에서는 처음 접근한 모든 사용자에게 초기 냉장고 12개를 시드합니다(Supabase 전환 시에는 사용자별 온보딩/시드 정책을 정해야 합니다).
- **소프트 삭제**: 프론트는 배열에서 제거하지만 API는 `status='DELETED'` + `deleted_at` 으로 행을 남깁니다(목록·추천 계산에서는 제외).
- **날짜 변경**: 시드 시점 기준으로 `expires_on` 이 정해지므로, 서버를 오래 켜 두면 D-day 가 흐릅니다(실제 날짜처럼 동작).
- **단위가 다른 재료 합산**: `selectFood mergeCartIntoFridge` 와 동일하게 기존 단위를 유지한 채 수량만 합산합니다(예: 기존 `우유 1팩` 에 `우유 500ml` 매핑 상품을 더하면 `501팩`). 프론트와 동일한 규칙을 유지하기 위한 것이며, 단위 변환은 향후 개선 과제입니다.
- **설계상 추가한 것**: `GET /v1/fridge-scans/:scan_id`(분석 결과 조회), `recipe_completions` 이력 테이블, `409` 충돌 코드(중복 재료·이미 저장한 분석 결과), `summary`/`counts` 보조 필드.

---

## 6. 폴더 구조

```
work/selectFood-api/
├─ README.md                     # 이 문서
├─ AGENTS.md                     # AI 세션 공통 규칙 (단일 원본)
├─ CLAUDE.md                     # @AGENTS.md 한 줄
├─ AI_CONTEXT.md                 # 레포 온보딩 요약
├─ .env.example                  # 환경 변수 키 이름·설명만
├─ .gitignore
├─ package.json · tsconfig.json · tsconfig.build.json
├─ supabase/migrations/0001_init.sql   # PostgreSQL 15+ 스키마 + RLS + 제약·인덱스
├─ .github/workflows/secret-scan.yml   # 시크릿 스캔 CI
├─ src/
│  ├─ server.ts                  # 진입점 (listen · graceful shutdown)
│  ├─ app.ts                     # buildServer — 플러그인·서비스·라우트 조립
│  ├─ config.ts                  # 환경 변수 → AppConfig
│  ├─ plugins/
│  │  ├─ auth.ts                 # demo / Supabase JWT 인증 훅
│  │  ├─ cors.ts                 # CORS
│  │  └─ error-handler.ts        # 오류 봉투 · 404
│  ├─ schemas/                   # Zod 요청 스키마 (common · pagination · ingredients · fridge-scans · recipes · cart-imports)
│  ├─ routes/                    # health · meta · ingredients · fridge-scans · recipes · cart-imports
│  ├─ services/
│  │  ├─ ingredient-service.ts   # 기능 1 — 냉장고 요약·CRUD
│  │  ├─ fridge-scan-service.ts  # 기능 1 — 촬영 인식·수정·commit
│  │  ├─ recipe-service.ts       # 기능 2 — 추천 목록·상세·완료
│  │  ├─ cart-import-service.ts  # 기능 3 — 장바구니 분석·추천·commit
│  │  ├─ meta-service.ts         # app-config 메타
│  │  ├─ vision/                 # VisionAdapter · MockVisionAdapter · OpenAiVisionAdapter
│  │  └─ cart-parser/            # CartParserAdapter · MockCartParserAdapter
│  ├─ repositories/
│  │  ├─ repository.ts           # 저장소 인터페이스
│  │  ├─ data/seed.ts            # selectFood 시드 데이터 (12·9·9·6)
│  │  └─ in-memory/in-memory-repositories.ts
│  └─ lib/
│     ├─ recipe-engine.ts        # helpers.js 이식 (평가·필터·차감·합산·추천 요약·조사)
│     ├─ date.ts                 # KST 날짜·ISO UTC 시각
│     ├─ cursor.ts               # 커서 인코딩/디코딩 (keyset)
│     ├─ errors.ts               # AppError
│     ├─ serializers.ts          # DTO 변환 (snake_case)
│     └─ upload.ts               # 멀티파트 메모리 버퍼 읽기 · 즉시 파기
└─ tests/
   ├─ helpers.ts                 # inject · multipart · 봉투/snake_case 검증
   ├─ health-meta.test.ts        # /health, /v1/meta/app-config
   ├─ contract.test.ts           # 봉투 · snake_case · 페이지네이션 · limit · offset 거부 · 인증 모드
   ├─ ingredients.test.ts        # 초기 12개 · 임박 2개 · 5/4 · CRUD · 소프트 삭제
   ├─ fridge-scans.test.ts       # 인식 9개 · original_destroyed_at · 수정 · commit · 업로드 검증
   ├─ recipes.test.ts            # 바로 가능 5 · 거의 가능 4 · 태그 · 상세 · 완료 차감 · 422
   ├─ cart-imports.test.ts       # 6→5 매핑 · 추천(+2, 5→7) · 매핑 수정 · commit 합산
   ├─ vision-adapter.test.ts     # OpenAI 비전 어댑터 확장 포인트
   └─ e2e-flow.test.ts           # 01→09 전체 E2E 플로우
```

---

## 7. 테스트

```bash
npm test
```

- Node 내장 test runner + `tsx` 로 TypeScript 테스트를 바로 실행합니다. 모든 요청은 Fastify `app.inject()` 로 실제 라우트·플러그인·검증을 통과합니다.
- 커버 범위(43개 테스트):
  - `GET /health`, `GET /v1/meta/app-config`
  - 응답 봉투(`data`, `next_cursor`, `error: { code, message, details }`)와 `snake_case`
  - 커서 페이지네이션(12개를 5+5+2, 레시피 4개를 2+2), `limit` 검증(0·51·문자 등 400), `offset` 거부(400 `INVALID_QUERY`), 잘못된 cursor(400)
  - 초기 냉장고 12개 → 바로 가능 5 / 거의 가능 4, 유통기한 임박 2개(우유 D-1·두부 D-2)
  - `POST /v1/fridge-scans`(`original_destroyed_at`, 9개 인식, 김치·버섯 `needs_review`, 응답에 base64·URL 없음) → 수정·삭제 표시·직접 추가 → `commit` 후 냉장고 갱신(13개, ready 6 / almost 3)
  - `POST /v1/recipes/tofu-kimchi/complete` 후 두부·김치·대파 삭제, 돼지고기 150g, 요약(9개, ready 1 / almost 4), 부족 레시피 완료 422
  - `POST /v1/cart-imports` → `recommendations`(`before 5`, `after 7`, `delta 2`, 파개장·김치찌개, 버섯 크림파스타 부족 파스타면) → 매핑 수정 시 재계산 → `commit` 후 합산(15개, ready 7 / almost 2)
  - 잘못된 입력 400/415/422, 없는 리소스 404, 중복·재커밋 409, 업로드 크기 413
  - supabase 인증 모드(토큰 없음/무효 401, 사용자 격리, 설정 누락 503)
  - OpenAI 비전 어댑터 확장 포인트(응답 파싱·confidence<0.8 → `needs_review`·단위 보정·키 없음 503)
  - 전체 3개 기능 E2E 흐름

---

## 8. Supabase(PostgreSQL) 전환

- 스키마: `supabase/migrations/0001_init.sql` — `ingredients`, `fridge_scans`, `fridge_scan_items`, `cart_imports`, `cart_import_items`, `recipe_completions` (모두 `id uuid PK`, `created_at`, `updated_at`, enum/check, RLS 활성화, `original_destroyed_at` 포함, 이미지 바이너리·base64·URL 컬럼 없음).
- 저장소는 `src/repositories/repository.ts` 인터페이스 뒤에 있으므로, 같은 인터페이스를 구현하는 Supabase 구현체를 `createInMemoryRepositories` 대신 주입하면 됩니다. 서버는 service role 로 접근하되 서비스 계층에서 `userId` 소유권을 항상 재검증합니다(RLS 는 심층 방어).
- 마이그레이션 적용(예): `supabase db push` 또는 `psql "$DATABASE_URL" -f supabase/migrations/0001_init.sql`

---

## 9. 향후 확장 포인트

1. **실제 비전 API** — `OpenAiVisionAdapter` (`VISION_PROVIDER=openai`, `OPENAI_API_KEY`) 로 사진에서 `{ name, amount, unit, confidence }` 인식. `confidence < 0.8` 은 `needs_review: true`.
2. **장바구니 캡처 OCR/LLM 매핑** — `CartParserAdapter` 인터페이스를 유지한 채 실제 OCR·LLM 매핑으로 교체.
3. **Supabase 저장소·인증** — `AUTH_MODE=supabase` 로 전환, `DATABASE_URL` 기반 구현체 연결.
4. **요리·영양 데이터** — `nutrition` 필드, 인분 조절, 조리 타이머, 알레르기·식단 태그.
5. **쇼핑 마이데이터·딥링크** — 주문내역 자동 동기화, 공유 시트(PWA `share_target`).
6. **단위 변환** — 다른 단위 재료 합산(팩 ↔ ml 등) 규칙 고도화.
7. **Rate limit** — 업로드·분석 경로 제한 (API 레포 `api-spec.md` §19 기준).

---

## 10. 비공개

이 레포는 private 입니다. 비밀키·개인정보·원본 인증/촬영 이미지는 커밋·로그·스크린샷 어디에도 넣지 않습니다.
