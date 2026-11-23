import { Hono } from 'hono';
import { asUserId, createInvite, getAdminSettings, listInvites, listMembers, memberUsage, setAdminSettings, setMemberStatus } from '@dmi/core';
import type { InviteView } from '@dmi/core';
import { patchAdminSettingsBody, patchMemberBody } from '@dmi/api-contract';
import type { InviteDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireOwner } from '../session';

const inviteDto = (i: InviteView): InviteDto => ({ code: i.code, createdAt: i.createdAt, expiresAt: i.expiresAt, usedAt: i.usedAt, state: i.state, usedByEmail: i.usedByEmail });

/** 관리자 전용 (FR-34·36). 소유자가 아니면 403 */
export const adminRoutes = new Hono<AppEnv>()
  .use('/admin/*', requireOwner)
  .get('/admin/invites', async (c) => c.json({ invites: (await listInvites(c.get('deps'))).map(inviteDto) }))
  .post('/admin/invites', async (c) => {
    const i = await createInvite(c.get('deps'), c.get('user')!.id);
    return c.json({ invite: inviteDto({ ...i, state: 'open', usedByEmail: null }) }, 201);
  })
  .get('/admin/members', async (c) => {
    const d = c.get('deps');
    const [ms, usage] = await Promise.all([listMembers(d), memberUsage(d)]);
    return c.json({ members: ms.map((m) => ({ ...m, usage: usage.get(m.id) })) });
  })
  .patch('/admin/members/:id', async (c) => {
    const b = await body(c, patchMemberBody);
    if (!b.ok) return b.res;
    const r = await setMemberStatus(c.get('deps'), asUserId(c.req.param('id')), b.data.status);
    return r.ok ? c.json({ member: r.value }) : fail(c, r.error);
  })
  .get('/admin/settings', async (c) => c.json({ settings: await getAdminSettings(c.get('deps')) }))
  .patch('/admin/settings', async (c) => {
    const b = await body(c, patchAdminSettingsBody);
    if (!b.ok) return b.res;
    return c.json({ settings: await setAdminSettings(c.get('deps'), b.data) });
  });
