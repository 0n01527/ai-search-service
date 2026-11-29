/** 유스케이스 결과: 오류는 문장이 아니라 코드와 인자로 (11장) */
export interface AppError {
  code: string;
  params?: Record<string, string | number | boolean>;
}
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };
export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const err = <T = never>(code: string, params?: AppError['params']): Result<T> => ({ ok: false, error: params ? { code, params } : { code } });
