import { describe, expect, it } from 'vitest';
import { githubLogin } from '../src/features/prep/githubLogin';

describe('GitHub 아이디 입력', () => {
  it.each([
    ['0n01527', '0n01527'],
    ['@0n01527', '0n01527'],
    // 입력칸 예시 그대로 (https 없이) — 예전에는 "github.com"을 아이디로 읽었다
    ['github.com/0n01527', '0n01527'],
    ['www.github.com/0n01527', '0n01527'],
    ['https://github.com/0n01527', '0n01527'],
    ['  https://GitHub.com/0n01527/flappy-buddy?tab=readme  ', '0n01527'],
  ])('%s → %s', (input, login) => expect(githubLogin(input)).toBe(login));
});
