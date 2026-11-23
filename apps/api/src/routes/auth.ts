import { Hono } from 'hono';
import { changePassword, deleteAccount, login, logout, registerWithInvite, toPublicUser, updateMe } from '@dmi/core';
import { changePasswordBody, deleteAccountBody, loginBody, patchMeBody, signupBody } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { clearSessionCookie, requireUser, setSessionCookie } from '../session';

export const authRoutes = new Hono<AppEnv>()
  .post('/auth/signup', async (c) => {
    const b = await body(c, signupBody);
    if (!b.ok) return b.res;
    const r = await registerWithInvite(c.get('deps'), b.data);
    if (!r.ok) return fail(c, r.error);
    setSessionCookie(c, r.value.token);
    return c.json({ user: r.value.user }, 201);
  })
  .post('/auth/login', async (c) => {
    const b = await body(c, loginBody);
    if (!b.ok) return b.res;
    const r = await login(c.get('deps'), { ...b.data, ip: c.req.header('cf-connecting-ip') ?? 'local' });
    if (!r.ok) return fail(c, r.error);
    setSessionCookie(c, r.value.token);
    return c.json({ user: r.value.user });
  })
  .post('/auth/logout', async (c) => {
    const t = c.get('token');
    if (t) await logout(c.get('deps'), t);
    clearSessionCookie(c);
    return c.body(null, 204);
  })
  .get('/me', requireUser, (c) => c.json({ user: toPublicUser(c.get('user')!) }))
  .patch('/me', requireUser, async (c) => {
    const b = await body(c, patchMeBody);
    if (!b.ok) return b.res;
    const r = await updateMe(c.get('deps'), c.get('user')!, b.data);
    return r.ok ? c.json({ user: r.value }) : fail(c, r.error);
  })
  .post('/me/password', requireUser, async (c) => {
    const b = await body(c, changePasswordBody);
    if (!b.ok) return b.res;
    const r = await changePassword(c.get('deps'), c.get('user')!, { ...b.data, token: c.get('token')! });
    return r.ok ? c.body(null, 204) : fail(c, r.error);
  })
  // 탈퇴 (FR-37): 바로 로그아웃되고, 남은 원본은 Cron이 이어서 지운다
  .post('/me/delete', requireUser, async (c) => {
    const b = await body(c, deleteAccountBody);
    if (!b.ok) return b.res;
    const r = await deleteAccount(c.get('deps'), c.get('user')!, b.data);
    if (!r.ok) return fail(c, r.error);
    clearSessionCookie(c);
    return c.json(r.value);
  });
