-- Day 46 사용량 화면: 아낀 호출과 검색 수도 하루 합계로 센다
ALTER TABLE usage_daily ADD COLUMN dup_saves INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usage_daily ADD COLUMN cache_hits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE usage_daily ADD COLUMN searches INTEGER NOT NULL DEFAULT 0;
CREATE INDEX usage_daily_day ON usage_daily(day);
