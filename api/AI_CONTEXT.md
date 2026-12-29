# AI_CONTEXT.md — selectFood-api 온보딩 요약

> 작업을 시작하기 전에 이 파일 → `README.md` → `AGENTS.md` 순서로 읽는다.
> 규칙의 단일 원본은 `AGENTS.md`, API·정합성 상세는 `README.md` 다.

## 한 줄 요약

피그마 `음식추천기 UI 프로토타입` 9개 화면(01~09)과 `work/selectFood` 프론트엔드의 데이터·계산 규칙을 그대로 옮긴 **Fastify + Zod + TypeScript 백엔드 API**.
로컬·테스트에서는 DB·키 없이 인메모리 저장소 + 시드 데이터로 동작하고, 운영은 Supabase(PostgreSQL 15+) 마이그레이션(`supabase/migrations/0001_init.sql`)을 기준으로 한다.

## 스택

- Node 22+ · TypeScript 5.9 · Fastify 5 · Zod 4 · `@fastify/multipart` · `@fastify/cors`
- 테스트: Node 내장 test runner + `tsx`, Fastify `app.inject()`
- DB: Supabase / PostgreSQL 15+ (`supabase/migrations/0001_init.sql`, RLS 활성화)

## 계약 요약

- 경로: `/v1/...` (헬스만 `/health`)
- 응답: `{ data }` / 목록 `{ data, next_cursor }` / 오류 `{ error: { code, message, details } }`
- `snake_case`, 날짜 `YYYY-MM-DD`(KST), 시각 ISO-8601 UTC
- 커서 페이지네이션: `?cursor=&limit=` (기본 20 · 최대 50 · `offset` 금지)
- 소프트 삭제: `status='DELETED'` + `deleted_at`
- 인증: `AUTH_MODE=demo`(기본) | `AUTH_MODE=supabase`(Bearer JWT, `/auth/v1/user` 검증)
- 업로드: 메모리 버퍼만 → 분석 후 즉시 0으로 덮어 파기 → `original_destroyed_at` 만 기록

## 도메인 3기능 ↔ 코드

| 기능 | 화면 | 서비스 | 라우트 |
| --- | --- | --- | --- |
| 1. 냉장고·촬영 인식 | 01→02→03→01 | `ingredient-service.ts`, `fridge-scan-service.ts` | `routes/ingredients.ts`, `routes/fridge-scans.ts` |
| 2. 요리 추천·완료 | 04·05→06→01 | `recipe-service.ts` + `lib/recipe-engine.ts` | `routes/recipes.ts` |
| 3. 장바구니·구매 후 추천 | 07→08→09→01 | `cart-import-service.ts` | `routes/cart-imports.ts` |

## 정합성 기준 수치 (초기 시드)

- 냉장고 12개(유통기한 임박: 우유 D-1 · 두부 D-2) → **바로 가능 5 / 거의 가능 4**
- 촬영 인식 결과 **9개**(김치·버섯 `needs_review: true`)
- 두부김치 완료 → 두부·김치·대파 삭제, 돼지고기 300g → 150g, 냉장고 9개 (ready 1 / almost 4)
- 장바구니 6개 상품 → 식재료 5개(대파·계란·고사리·참치캔·생크림), 구매 후 추천 **+2개 · 5개에서 7개로**(파개장·김치찌개), 하나만 더 사면 **버섯 크림파스타(부족: 파스타면)**
- 장바구니 commit 후 → 냉장고 15개, **ready 7 / almost 2**

## 시드·계산 원본

- 시드: `src/repositories/data/seed.ts` ← `work/selectFood/src/data/appData.js`
- 계산: `src/lib/recipe-engine.ts` ← `work/selectFood/src/lib/helpers.js`

**`work/selectFood/` 는 읽기 전용**이다. 수정하지 않는다.

## 자주 쓰는 명령

```bash
npm install
npm run dev         # http://localhost:3000
npm run typecheck
npm run build
npm test
npm start           # dist/server.js
```

## 환경 변수

`.env.example` 참고. `APP_NAME=selectFood`, `PORT`, `NODE_ENV`, `AUTH_MODE`, `DEMO_USER_ID`, `CORS_ORIGINS`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VISION_PROVIDER`, `OPENAI_VISION_MODEL`, `OPENAI_API_KEY`.
실제 키는 커밋 금지.

## 알려진 한계 / TODO

- 비전 인식·장바구니 파싱은 목 어댑터(`MockVisionAdapter`, `MockCartParserAdapter`). `VISION_PROVIDER=openai` 로 OpenAI 비전 어댑터 확장 포인트 분리.
- 레시피 영양 정보 없음 → `nutrition: null`.
- 단위가 다른 재료 합산은 프론트와 같이 기존 단위 유지(단위 변환 미지원).
- Supabase 저장소 구현체는 아직 없음(인터페이스 `src/repositories/repository.ts` 만 존재) — 인메모리 기본.
