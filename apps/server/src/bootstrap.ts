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
  // Claude가 있으면 러너로, 없으면 규칙 분류로 (auto)
  await d.settings.set(`ai_mode:${id}`, 'auto');
  return 'created';
}
