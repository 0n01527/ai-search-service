# 받아들이기 기준 — 취업 준비 기능

SRS+PRD v1.0의 JR 요구사항마다 통과한 자동 테스트가 어디 있는지 적는다. 모두 `npm run check`와 `npm run e2e`(3크기 × ko·en)로 확인한다.
검색·정리 기반 기능(드롭·추출·검색·우주·내보내기)의 표는 [`archive/acceptance-search.md`](archive/acceptance-search.md)에 그대로 있고, 그 테스트도 계속 돈다.
실제 Claude 토큰·GPU처럼 내 PC에서만 볼 수 있는 것은 [`laptop-todo.md`](laptop-todo.md).

| ID | 요구사항 | 자동 테스트 | E2E (`scripts/e2e/full.py` 5단계) |
| --- | --- | --- | --- |
| JR-01 | 공고 넣기: 공고 화면에서 넣으면 공고, 홈에서 넣으면 본문으로 추정 | `career.test.ts`(guessPurpose·registerCareerDoc), `career.worker.test.ts`(용도 미지정 → 공고), `career-screen.test.tsx`(붙여넣기) | 공고 화면 파일 넣기 → 목록 |
| JR-02 | 필수·우대 요구 항목, 하는 일, 전형, 마감, 원문 근거 | `career.test.ts`(parsePostingRules·머리글 없는 공고·마크다운·X(주)), `career.worker.test.ts`(인용이 원문에 있다) | 요구 항목마다 형광펜 근거 |
| JR-03 | 경험 자료 → STAR 카드, 기술·역량 태그 | `career.test.ts`(extractExperienceRules·STAR 순서·제목), `career.worker.test.ts` | 경험 화면 파일 넣기 → 카드 |
| JR-04 | 카드 고치기, 고친 칸은 AI가 덮지 않음, 직접 쓰기·지우기 | `career.test.ts`(patchExperience·replaceItemCards), `career-screen.test.tsx` | — |
| JR-05 | 갭 분석: 충족·부분·부족 + 근거, 준비도(예측 아님), 다음 할 일, 내 판정 | `career.test.ts`(judgeRules·enforceEvidence·readiness·fingerprint), `career.worker.test.ts`, `career-screen.test.tsx` | 충족 2개 이상, 우대 하나를 "부분"으로 → "내가 정함" |
| JR-06 | 역량 지도: 내 경험·공고 요구·빈 필수 역량 | `career.test.ts`(careerMap), `career.worker.test.ts`, `career-screen.test.tsx` | 공고 고르기 → 필수 테두리 → 점 선택 → 경험 링크 |
| JR-07 | 면접 질문, 답 점검 | `career.test.ts`(interviewQuestionsRules·reviewAnswerRules·답을 쓰면 질문 고정), `career.worker.test.ts`, `career-screen.test.tsx` | 답 쓰고 점검 → 피드백 |
| JR-08 | 지원 현황 6단계, 날짜, D-day | `career.test.ts`(moveStage·dDay), `career.worker.test.ts`, `career-screen.test.tsx` | → 버튼으로 다음 단계 |
| JR-09 | 자소서 도우미: 문항에 맞는 카드 3장, 글자 수(공백 포함)·STAR 점검, 대신 쓰지 않음 | `career.test.ts`(suggestForEssay·reviewEssayRules), `career.worker.test.ts`, `career-screen.test.tsx` | — |
| JR-11 | 역량 합치기 (직업기초능력은 보호) | `career.test.ts`(mergeCompetencies), `career.worker.test.ts`, `career-screen.test.tsx` | — |
| JR-12 | 오늘 할 일 추천: 마감·준비도·빈 칸·면접 단계로 고르고 이유를 함께 (LLM 0번) | `recommend.test.ts`, `career.worker.test.ts`(추천 API), `career-screen.test.tsx` | 홈의 오늘 할 일 칸 |
| JR-13 | 공고 맞춤 추천: 비슷한 공고, 부족한 역량을 메울 내 자료 → 카드로 만들기 | `recommend.test.ts`, `career.worker.test.ts`, `career-screen.test.tsx` | — |
| JR-14 | 대화 연습: 경험 카드 디테일 7가지 점검, 내 답에서 단어를 집는 꼬리질문(6단계·막힘 표시), 20분 모의 대화(구간 시계), 떠오른 생각 메모(남음) | `drill.test.ts`, `practice-notes.test.ts`, `career.worker.test.ts`(대화 연습·메모 API), `career-screen.test.tsx` | — |
| JR-10 | 직무 트렌드 (LLM 0번) | `career.test.ts`(roleTrends), `career.worker.test.ts` | 역량 지도 오른쪽 |
| NFR | Claude 출력 검증: 스키마, 원문 인용, 후보 밖 경험 버림, 금지 표현 | `career.test.ts`(parse*Output·locateQuote·hasBannedClaim·completeCareerTask) | — |
| NFR | 러너: 낡은 작업은 넘기지 않음, 실패 재시도, 규칙 결과 유지 | `packages/core/test/runner.test.ts`(러너와 취업 준비 작업) | — |
| NFR | 저장소 계약 (메모리·SQLite 같은 동작, userId 범위) | `packages/contracts/src/career.ts` | — |
| NFR | 비용 0원: 종량제 키가 있으면 시작하지 않음 | `apps/server/test/server.test.ts`(guardBilling) | — |
| NFR | 휴지통·영구 삭제와 취업 데이터 | `career.worker.test.ts`(휴지통이면 숨김), `edit.ts` deleteItemForever | — |
| NFR | 반응형·한영·가로 넘침 없음 | `career-screen.test.tsx`(ko), i18n 카탈로그 테스트(ko·en 키 같음) | 360·768·1440 × ko·en, 넘침 검사 |
| NFR | 사용량을 사람이 읽기 쉽게: 누가·무엇에·날마다, 토큰은 접어 둠 | `usage-screen.test.tsx` | — |
| NFR | 마스코트 도큐리: 표정이 상태를 따르고, 뜻은 글로도 (그림은 화면 읽기에서 숨김), 없는 주소 안내 | `mascot-screen.test.tsx` | — |
