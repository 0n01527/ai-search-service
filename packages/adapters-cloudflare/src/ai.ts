import { estimateNeurons } from '@dmi/core';
import type { LanguageModel, RunnerPresence } from '@dmi/core';
import type { AiBinding } from './vectors';

/** Qwen3는 생각(thinking) 모드가 기본이라 끄고, 혹시 남은 <think> 덩어리는 걷어낸다 (docs/research.md) */
export function stripThinking(s: string): string {
  return s.replace(/<think>[\s\S]*?<\/think>/gu, '').replace(/^[\s\S]*<\/think>/u, '').trim();
}

/** 회원용 LLM: Workers AI (JSON 모드, 짧은 입력) */
export function workersAiModel(ai: AiBinding, model = '@cf/qwen/qwen3-30b-a3b-fp8'): LanguageModel {
  return {
    provider: 'workers-ai',
    async complete(req) {
      const r = (await ai.run(model, {
        messages: [{ role: 'system', content: req.system }, { role: 'user', content: `${req.prompt}\n\n/no_think` }],
        max_tokens: req.maxOutputTokens,
        temperature: 0.2,
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
        chat_template_kwargs: { enable_thinking: false },
      })) as { response?: unknown; choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      // Workers AI는 모델에 따라 response(문자열·객체) 또는 OpenAI 형식 choices로 돌려준다
      const raw = typeof r.response === 'string' ? r.response : r.response !== undefined ? JSON.stringify(r.response) : r.choices?.[0]?.message?.content ?? '';
      const text = stripThinking(raw);
      const inputTokens = r.usage?.prompt_tokens ?? Math.ceil((req.system.length + req.prompt.length) / 2);
      const outputTokens = r.usage?.completion_tokens ?? Math.ceil(text.length / 2);
      return { text, inputTokens, outputTokens, neurons: estimateNeurons(model, inputTokens, outputTokens), model, provider: 'workers-ai' };
    },
  };
}

/** 러너 하트비트: 90초 안에 신호가 있으면 켜진 것으로 본다 */
export function d1RunnerPresence(db: D1Database, windowMs = 90_000): RunnerPresence {
  return {
    async heartbeat(id, at) {
      await db.prepare('INSERT INTO runner_presence (runner_id, last_seen) VALUES (?, ?) ON CONFLICT(runner_id) DO UPDATE SET last_seen = excluded.last_seen').bind(id, at).run();
    },
    async isOnline(now) {
      const r = await db.prepare('SELECT MAX(last_seen) AS t FROM runner_presence').first<{ t: number | null }>();
      return r?.t !== null && r?.t !== undefined && now - Number(r.t) <= windowMs;
    },
  };
}
