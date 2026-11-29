/** 처음 실행: 계정이 하나도 없으면 .env의 이메일·비밀번호로 내 계정을 만든다 (그 뒤에는 아무것도 하지 않는다) */
import { asUserId } from '@dmi/core';
import type { Deps } from '../../api/src/deps';
import type { ServerConfig } from './config';

export async function ensureOwner(d: Deps, owner: ServerConfig['owner']): Promise<'created' | 'exists' | 'missing'> {
  if (await d.users.count() > 0) return 'exists';
  if (!owner) return 'missing';
  const id = asUserId(d.ids.next());
  await d.users.create({
    id, email: owner.email, displayName: owner.name, passwordHash: await d.passwords.hash(owner.password),
    role: 'owner', locale: owner.locale, status: 'active', createdAt: d.clock.now(),
  });
  return 'created';
}

/**
 * 실행할 때마다 처리 방식을 설정에 맞춘다: Claude 구독이 있으면 러너(auto), 없으면 서버 안 대체 모델(규칙, 'workers-ai' 자리).
 * 그래서 토큰을 넣거나 빼고 다시 시작하기만 하면 된다.
 */
export async function syncAiMode(d: Deps, claude: boolean): Promise<void> {
  for (const u of await d.users.list()) await d.settings.set(`ai_mode:${u.id}`, claude ? 'auto' : 'workers-ai');
}
