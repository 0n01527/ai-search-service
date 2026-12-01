import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppError } from '@dmi/core';
import type { z } from 'zod';

const STATUS: Record<string, ContentfulStatusCode> = {
  VALIDATION: 400, INVALID_EMAIL: 400, WEAK_PASSWORD: 400, UNSUPPORTED_LOCALE: 400, INVALID_NAME: 400,
  UNAUTHENTICATED: 401, INVALID_CREDENTIALS: 401,
  FORBIDDEN: 403, CSRF_REJECTED: 403, ACCOUNT_SUSPENDED: 403, SIGNUP_CLOSED: 403,
  not_found: 404, INVITE_INVALID: 404, SHARE_MEMBER_NOT_FOUND: 404,
  SHARE_LOGIN_REQUIRED: 401, SHARE_EXPIRED: 410, SHARE_REVOKED: 410, SHARE_LIMIT: 429,
  INBOX_CLOSED: 403, INBOX_DAILY_LIMIT: 429, INBOX_FULL: 409, INBOX_FILE_MISSING: 409,
  WRONG_PASSWORD: 403, OWNER_CANNOT_LEAVE: 403,
  AI_DISABLED: 409, SERVICE_BUDGET: 429, MEMBER_DAILY_LIMIT: 429, AI_FAILED: 502,
  EMAIL_TAKEN: 409, INVITE_USED: 409, OWNER_EXISTS: 409, JOB_CONFLICT: 409, CATEGORY_EXISTS: 409,
  INVITE_EXPIRED: 410,
  FILE_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  github_off: 503, github_not_found: 404, github_rate: 429, github_failed: 502,
  public_jobs_off: 503, public_jobs_key: 502, public_jobs_rate: 429, public_jobs_failed: 502,
};

export function fail(c: Context, e: AppError) {
  if (e.code === 'RATE_LIMITED' && e.params?.retryAfterSec) c.header('Retry-After', String(e.params.retryAfterSec));
  return c.json({ error: e }, STATUS[e.code] ?? 400);
}

export async function body<S extends z.ZodTypeAny>(c: Context, schema: S): Promise<{ ok: true; data: z.infer<S> } | { ok: false; res: Response }> {
  let raw: unknown;
  try { raw = await c.req.json(); } catch { return { ok: false, res: fail(c, { code: 'VALIDATION', params: { field: 'body' } }) }; }
  const r = schema.safeParse(raw);
  if (!r.success) return { ok: false, res: fail(c, { code: 'VALIDATION', params: { field: r.error.issues[0]?.path.join('.') || 'body' } }) };
  return { ok: true, data: r.data };
}
