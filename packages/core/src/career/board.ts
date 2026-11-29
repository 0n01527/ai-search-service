/** 지원 현황 보드 (JR-08): 6단계, 단계를 옮기면 그날을 기록한다. 마감 D-day는 날짜 문자열끼리 계산 (시간대 영향 없음) */
import { STAGES } from './types';
import type { Application, Stage } from './types';

export function isStage(s: unknown): s is Stage {
  return typeof s === 'string' && (STAGES as string[]).includes(s);
}

export function moveStage(app: Pick<Application, 'stage' | 'dates'>, to: Stage, today: string): Pick<Application, 'stage' | 'dates'> {
  return { stage: to, dates: { ...app.dates, [to]: app.dates[to] ?? today } };
}

/** 마감까지 남은 날 (오늘 마감 = 0, 지났으면 음수) */
export function dDay(deadline: string | null, today: string): number | null {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}$/u.test(deadline)) return null;
  return Math.round((Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
