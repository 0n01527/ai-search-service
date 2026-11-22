import type { AuthDeps } from '@dmi/core';

/** 유스케이스가 쓰는 의존성 묶음. container.ts가 env로부터 만든다 (P3) */
export type Deps = AuthDeps;
export interface AppConfig {
  /** 로컬 http 개발에서도 __Host- 쿠키는 Secure가 필요하다: localhost는 브라우저가 허용 */
  cookieSecure: boolean;
}
