/**
 * GitHub 아이디 입력 → 아이디. 입력칸 예시가 "github.com/내아이디"라서 주소 꼴을 모두 받는다:
 * 0n01527 · @0n01527 · github.com/0n01527 · www.github.com/0n01527 · https://github.com/0n01527/저장소 → 0n01527
 */
export function githubLogin(input: string): string {
  return input.trim()
    .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//iu, '')
    .replace(/^@/u, '')
    .split(/[/?#]/u)[0] ?? '';
}
