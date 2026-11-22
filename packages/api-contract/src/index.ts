/** 프론트와 백엔드가 같이 쓰는 요청·응답 스키마 (9장). 한쪽이 바뀌면 다른 쪽이 컴파일에서 깨진다 */
import { z } from 'zod';

export const locale = z.enum(['ko', 'en']);
export const role = z.enum(['owner', 'member']);

export const signupBody = z.object({
  code: z.string().trim().min(4).max(40),
  email: z.string().trim().max(254),
  password: z.string().max(200),
  displayName: z.string().max(40).default(''),
  locale: locale.default('ko'),
});
export const loginBody = z.object({ email: z.string().trim().max(254), password: z.string().max(200) });
export const patchMeBody = z.object({ displayName: z.string().max(40).optional(), locale: locale.optional() }).strict();
export const changePasswordBody = z.object({ current: z.string().max(200), next: z.string().max(200) });

export const publicUser = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string(),
  role,
  locale,
  createdAt: z.number(),
});
export const meResponse = z.object({ user: publicUser });

export type SignupBody = z.input<typeof signupBody>;
export type LoginBody = z.infer<typeof loginBody>;
export type PatchMeBody = z.infer<typeof patchMeBody>;
export type PublicUserDto = z.infer<typeof publicUser>;

/** 서버가 돌려주는 오류 코드. 문장은 화면이 카탈로그(errors.<code>)에서 만든다 */
export const ERROR_CODES = [
  'not_found', 'VALIDATION', 'UNAUTHENTICATED', 'FORBIDDEN', 'CSRF_REJECTED', 'INTERNAL',
  'INVITE_INVALID', 'INVITE_USED', 'INVITE_EXPIRED', 'EMAIL_TAKEN', 'INVALID_EMAIL', 'WEAK_PASSWORD', 'UNSUPPORTED_LOCALE', 'INVALID_NAME',
  'SIGNUP_CLOSED', 'INVALID_CREDENTIALS', 'RATE_LIMITED', 'ACCOUNT_SUSPENDED', 'OWNER_EXISTS',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ApiError { error: { code: string; params?: Record<string, string | number | boolean> } }

export const inviteDto = z.object({
  code: z.string(), createdAt: z.number(), expiresAt: z.number(), usedAt: z.number().nullable(),
  state: z.enum(['open', 'used', 'expired']), usedByEmail: z.string().nullable(),
});
export const memberDto = publicUser.extend({ status: z.enum(['active', 'suspended']) });
export const patchMemberBody = z.object({ status: z.enum(['active', 'suspended']) });
export const adminSettings = z.object({ signupOpen: z.boolean(), aiEnabled: z.boolean() });
export const patchAdminSettingsBody = adminSettings.partial().strict();
export type InviteDto = z.infer<typeof inviteDto>;
export type MemberDto = z.infer<typeof memberDto>;
export type AdminSettingsDto = z.infer<typeof adminSettings>;
