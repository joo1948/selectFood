# AGENTS.md — selectFood-api (음식추천기 백엔드)

> 이 파일은 `selectFood-api` 레포의 모든 AI 세션(Claude Code, Codex, Cursor, Gemini, Copilot 등)이 따르는 진입 지침입니다.
> `CLAUDE.md` 는 `@AGENTS.md` 로 이 파일을 참조합니다. **지침 수정은 이 파일 하나만** 하면 됩니다.
> 데이터·계산 규칙의 원본은 `work/selectFood`(프론트엔드)와 피그마 `음식추천기 UI 프로토타입` 9개 화면입니다.

## 0. 작업 시작 전 필독

- [ ] `README.md` — API 계약·엔드포인트·정합성 메모 확인
- [ ] `work/selectFood/src/data/appData.js` · `work/selectFood/src/lib/helpers.js` — 시드 데이터·계산 규칙 원본
- [ ] `supabase/migrations/0001_init.sql` — DB 스키마·제약·RLS
- [ ] `src/lib/recipe-engine.ts` — helpers.js 이식본 (수치가 바뀌면 테스트도 함께 수정)

**프론트엔드는 건드리지 않는다.** `work/selectFood/` 와 `After-School-DJ/APP` 은 읽기 전용 참고 자료이며, 모든 산출물은 이 레포 안에만 작성한다.

## 1. 이 레포 고유 규칙

- **계약 우선(Contract-first)**: 경로는 `/v1`, JSON 필드는 `snake_case`, 성공 `{ "data": ... }`(목록은 `+ next_cursor: string | null`), 오류 `{ "error": { "code", "message", "details" } }`, 날짜 `YYYY-MM-DD`(KST), 시각 ISO-8601 UTC, 커서 페이지네이션(`?cursor=&limit=`, 기본 20·최대 50, **`offset` 금지**).
- **selectFood 정합성**: 초기 냉장고 12개 → 바로 가능 5 / 거의 가능 4, 인식 결과 9개(김치·버섯 `needs_review`), 두부김치 완료 → 두부·김치·대파 제거 + 돼지고기 300g→150g, 장바구니 6개 → 식재료 5개, 구매 후 추천 `+2개 · 5개에서 7개로`(파개장·김치찌개, 버섯 크림파스타 부족 파스타면). 시드·규칙을 바꾸면 `tests/` 의 기대값도 함께 바꾼다.
- **권한은 서버에서 판단**: 클라이언트 `user_id` 를 신뢰하지 않는다. `AUTH_MODE=demo` 는 개발·테스트 전용, 운영은 `AUTH_MODE=supabase`(Bearer JWT 검증, 설정 누락 시 fail-closed 503).
- **업로드 원본 즉시 파기**: 멀티파트/이미지는 **메모리 버퍼로만** 읽어 분석 후 0으로 덮어 파기(`wipeFiles`)한다. 디스크·Storage·임시 URL·base64·로그·APM 어디에도 저장하지 않는다. DB·응답에는 `original_destroyed_at` 시각만 기록한다.
- **소프트 삭제**: `status = 'DELETED'`, `deleted_at`. 목록·추천 계산에서 제외하되 행은 남긴다.
- **저장소 경계**: 서비스는 `src/repositories/repository.ts` 인터페이스에만 의존한다. 로컬·테스트는 인메모리(`in-memory/`) + 시드, 운영은 Supabase(PostgreSQL 15+, `supabase/migrations/`).
- **Zod 검증**: 요청 본문·쿼리·경로는 `src/schemas/` 의 스키마를 `parseWith` 로 통과시킨다. 검증 실패는 `400 VALIDATION_ERROR` + `details.issues[]`.
- **문서·주석·커밋**: 한국어 기본. 커밋은 Conventional Commits `<type>(<scope>): <요약>` (예: `feat(fridge-scans): 인식 결과 commit 추가`).
- **테스트**: Fastify `app.inject()` 기반 계약·E2E 테스트를 유지한다. `npm run typecheck`, `npm run build`, `npm test` 모두 통과해야 완료다.

## 2. 절대 금지 사항 (Do NOT)

- [ ] 비밀키·실제 API 키·개인정보를 코드·`.env.example`·로그·응답·커밋에 넣기
- [ ] 업로드 이미지(촬영·캡처)를 디스크·Storage·임시 URL·base64 컬럼·로그에 저장하기
- [ ] DB 테이블에 이미지 바이너리·base64·원본 URL 컬럼 두기 (허용: `original_destroyed_at` 시각만)
- [ ] `SUPABASE_SERVICE_ROLE_KEY`·`OPENAI_API_KEY`·`DATABASE_URL` 을 응답·에러·로그·클라이언트에 노출하기
- [ ] 클라이언트가 보낸 `user_id` 를 저장·조회 권한 판단에 사용하기
- [ ] `offset` 페이지네이션 허용하기
- [ ] 응답 필드에 camelCase 사용하기
- [ ] `work/selectFood/`(프론트엔드) 파일을 수정·생성·삭제하기
- [ ] 시드 데이터·계산 규칙을 프론트엔드와 어긋나게 바꾸기 (바꾸려면 양쪽을 함께 맞추고 README 정합성 메모 갱신)
- [ ] 외부 오류 메시지·요청 본문·스택을 그대로 클라이언트에 반환하기 (내부 오류는 `INTERNAL_ERROR` + `details: null`)

## 3. 작업 시작·종료 체크리스트

### 시작
- [ ] `README.md` 와 `src/lib/recipe-engine.ts` 확인
- [ ] 비밀값은 `.env`(로컬) 또는 시크릿 매니저에만 있는지 확인

### 종료
- [ ] `npm run typecheck` 통과
- [ ] `npm run build` 통과
- [ ] `npm test` 통과 (계약·E2E 포함)
- [ ] 응답·저장소에 원본 이미지·비밀값이 없는지 확인
- [ ] README 의 엔드포인트·오류 코드·정합성 수치가 구현과 일치하는지 확인
