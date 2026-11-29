/** 시간·ID·난수는 주입한다: 테스트가 결정적이 된다 (P5) */
export interface Clock {
  now(): number;
}
export interface IdGenerator {
  next(): string;
}
/** 공유 링크·세션처럼 추측할 수 없어야 하는 토큰(128비트 이상) */
export interface TokenGenerator {
  token(bytes?: number): string;
}
export interface Hasher {
  sha256Hex(data: string | Uint8Array): Promise<string>;
}
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, stored: string): Promise<{ ok: boolean; needsRehash: boolean }>;
}
