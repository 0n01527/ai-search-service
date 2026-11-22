import type { AdminSettingsDto, InviteDto, MemberDto, PatchMeBody, PublicUserDto, SignupBody } from '@dmi/api-contract';

/** 화면이 바깥 세계를 부르는 포트 (10장). HTTP 구현과 가짜 구현이 있다 */
export interface ApiClient {
  me(): Promise<PublicUserDto | null>;
  login(email: string, password: string): Promise<PublicUserDto>;
  signup(b: SignupBody): Promise<PublicUserDto>;
  logout(): Promise<void>;
  patchMe(b: PatchMeBody): Promise<PublicUserDto>;
  admin: {
    invites(): Promise<InviteDto[]>;
    createInvite(): Promise<InviteDto>;
    members(): Promise<MemberDto[]>;
    setMemberStatus(id: string, status: MemberDto['status']): Promise<MemberDto>;
    settings(): Promise<AdminSettingsDto>;
    patchSettings(p: Partial<AdminSettingsDto>): Promise<AdminSettingsDto>;
  };
}

export class ApiError extends Error {
  constructor(public code: string, public params: Record<string, string | number | boolean> = {}, public status = 0) {
    super(code);
  }
}
