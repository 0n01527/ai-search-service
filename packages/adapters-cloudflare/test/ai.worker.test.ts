import { stripThinking, workersAiModel, d1RunnerPresence } from '@dmi/adapters-cloudflare';
import type { AiBinding } from '@dmi/adapters-cloudflare';
import { freshDb } from './helpers';

describe('WorkersAiModel (qwen3)', () => {
  it('생각 모드를 끄고 JSON 모드로 부르며, 응답 형식 두 가지를 모두 읽는다', async () => {
    const seen: Record<string, unknown>[] = [];
    const ai: AiBinding = { async run(_m, input) { seen.push(input); return seen.length === 1 ? { response: '<think>음</think>{"a":1}', usage: { prompt_tokens: 2000, completion_tokens: 400 } } : { choices: [{ message: { content: '{"b":2}' } }] }; } };
    const m = workersAiModel(ai);
    const r = await m.complete({ purpose: 'classify', system: 's', prompt: 'p', maxOutputTokens: 400, locale: 'ko', json: true });
    expect(r.text).toBe('{"a":1}');
    expect(r.neurons).toBeCloseTo(21.4, 0);
    expect(seen[0]).toMatchObject({ max_tokens: 400, response_format: { type: 'json_object' }, chat_template_kwargs: { enable_thinking: false } });
    expect((seen[0]!.messages as { content: string }[])[1]!.content).toMatch(/\/no_think$/u);
    expect((await m.complete({ purpose: 'answer', system: 's', prompt: 'p', maxOutputTokens: 10, locale: 'ko', json: true })).text).toBe('{"b":2}');
  });
  it('끝나지 않은 생각 덩어리도 걷어낸다', () => {
    expect(stripThinking('생각중...</think>\n{"x":1}')).toBe('{"x":1}');
  });
});

describe('러너 하트비트', () => {
  it('90초 안에 신호가 있으면 켜짐', async () => {
    const p = d1RunnerPresence(await freshDb(['runner_presence']));
    expect(await p.isOnline(1000)).toBe(false);
    await p.heartbeat('laptop', 1000);
    expect(await p.isOnline(50_000)).toBe(true);
    expect(await p.isOnline(200_000)).toBe(false);
  });
});
