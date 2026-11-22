import { Hono } from 'hono';
import { asShareId, createShare, listShares, resolveShare, revokeShare } from '@dmi/core';
import type { ShareView } from '@dmi/core';
import { createShareBody } from '@dmi/api-contract';
import type { OpenShareDto, ShareDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';

export const toShareDto = (v: ShareView): ShareDto => ({
  id: v.share.id, path: `/s/${v.share.token}`, scope: v.share.scope, targetId: v.share.targetId, targetName: v.targetName, access: v.share.access,
  recipients: v.recipients.map((r) => ({ email: r.email, displayName: r.displayName })),
  expiresAt: v.share.expiresAt, createdAt: v.share.createdAt, revokedAt: v.share.revokedAt, state: v.state,
});

/** 공유 링크 만들기·목록·회수 (FR-26) */
export const shareRoutes = new Hono<AppEnv>()
  .use('/shares', requireUser).use('/shares/*', requireUser)
  .post('/shares', async (c) => {
    const b = await body(c, createShareBody);
    if (!b.ok) return b.res;
    const r = await createShare(c.get('deps'), c.get('user')!, b.data);
    return r.ok ? c.json({ share: toShareDto(r.value) }, 201) : fail(c, r.error);
  })
  .get('/shares', async (c) => c.json({ shares: (await listShares(c.get('deps'), c.get('user')!)).map(toShareDto) }))
  .delete('/shares/:id', async (c) => {
    const r = await revokeShare(c.get('deps'), c.get('user')!, asShareId(c.req.param('id')));
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  });

/**
 * 공유로 열기 (로그인 없이도). 토큰이 주소에 있으므로 다른 곳으로 새지 않게 Referrer를 막고 캐시하지 않는다.
 * Day 34에서 범위 안 항목 목록·검색·상세가 여기에 붙는다.
 */
export const openShareRoutes = new Hono<AppEnv>()
  .use('/s/*', async (c, next) => { await next(); c.header('Referrer-Policy', 'no-referrer'); c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex'); })
  .get('/s/:token', async (c) => {
    const user = c.get('user') ?? null;
    const r = await resolveShare(c.get('deps'), c.req.param('token'), user);
    if (!r.ok) return fail(c, r.error);
    const o = r.value;
    const dto: OpenShareDto = { scope: o.share.scope, title: o.title, ownerName: o.owner.displayName, access: o.share.access, expiresAt: o.share.expiresAt, canUpload: o.share.canUpload, isOwner: user?.id === o.owner.id };
    return c.json({ share: dto });
  });
