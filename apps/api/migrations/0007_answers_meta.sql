-- 요약 답변 캐시에 처리 경로를 보여 줄 정보 (Day 41 화면: 모델·토큰)
ALTER TABLE answers ADD COLUMN model TEXT NOT NULL DEFAULT '';
ALTER TABLE answers ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE answers ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
