// Day 4 실험: 회원용 Workers AI LLM이 분류 JSON을 안정적으로 내는가 (노트북에서 실행)
const { CLOUDFLARE_ACCOUNT_ID: A, CLOUDFLARE_API_TOKEN: T, MODEL = '@cf/qwen/qwen3-30b-a3b-fp8' } = process.env;
const prompt = '다음 문서를 분류해 JSON 하나로만 답해: {"title":"","summary_short":"","category":{"path":["",""],"is_new":false},"tags":[]}\n문서: UDP는 데이터의 경계가 존재하므로 sendto 3번 호출은 recvfrom 3번으로 받아야 한다.\n카테고리 목록: 학교/네트워크프로그래밍, 학교/기계학습, 생활/메모';
let ok = 0;
for (let i = 0; i < 10; i++) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${A}/ai/run/${MODEL}`, { method: 'POST', headers: { Authorization: `Bearer ${T}` }, body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: 400 }) });
  const j = await r.json(); const text = j.result?.response ?? j.result?.choices?.[0]?.message?.content ?? '';
  try { JSON.parse(String(text).replace(/^[^{]*/, '').replace(/[^}]*$/, '')); ok++; } catch { console.log('실패:', String(text).slice(0, 120)); }
}
console.log(`${MODEL}: JSON 파싱 성공 ${ok}/10`);
