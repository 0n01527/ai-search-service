import { Hono } from 'hono';
import { askQuestion, asCategoryId, asJobId, getAnswerJob } from '@dmi/core';
import type { ItemKind, Locale } from '@dmi/core';
import { answerBody, itemKind } from '@dmi/api-contract';
import type { AnswerDto, AnswerJobDto } from '@dmi/api-contract';
import type { AppEnv } from '../env';
import { body, fail } from '../http';
import { requireUser } from '../session';

/** 요약 답변 (FR-20): POST /api/answer, 러너에 맡긴 답은 GET /api/jobs/:id로 기다린다 */
export const answerRoutes = new Hono<AppEnv>()
  .post('/answer', requireUser, async (c) => {
    const b = await body(c, answerBody);
    if (!b.ok) return b.res;
    const kinds = (b.data.kind ?? '').split(',').filter((k) => itemKind.safeParse(k).success) as ItemKind[];
    const r = await askQuestion(c.get('deps'), c.get('user')!, {
      q: b.data.q, locale: b.data.locale as Locale | undefined, prefer: b.data.prefer,
      filters: { kinds: kinds.length ? kinds : undefined, from: b.data.from, to: b.data.to, categoryId: b.data.category ? asCategoryId(b.data.category) : undefined, tag: b.data.tag },
    });
    return r.ok ? c.json(r.value satisfies AnswerDto) : fail(c, r.error);
  })
  .get('/jobs/:id', requireUser, async (c) => {
    const r = await getAnswerJob(c.get('deps'), c.get('user')!, asJobId(c.req.param('id')));
    return r.ok ? c.json(r.value satisfies AnswerJobDto) : fail(c, r.error);
  });
