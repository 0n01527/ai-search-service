// Day 4 실험: Workers AI 임베딩 두 모델의 한국어 검색 비교 (노트북에서 실행)
// 사용법: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... node scripts/experiments/embed-compare.mjs
import { readFileSync } from 'node:fs';
const { ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID, TOKEN = process.env.CLOUDFLARE_API_TOKEN } = {};
if (!ACCOUNT || !TOKEN) { console.error('CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN이 필요해요'); process.exit(1); }
const set = JSON.parse(readFileSync(new URL('./mini-set.json', import.meta.url), 'utf8'));
// embeddinggemma-2는 입력 이름이 input이고 결과가 data[i].embedding이다 (docs/research.md), bge-m3는 text·data[i]
async function embed(model, texts, extra = {}) {
  const gemma = model.includes('embeddinggemma-2');
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${model}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ [gemma ? 'input' : 'text']: texts, ...extra }) });
  const j = await r.json(); if (!j.success) throw new Error(JSON.stringify(j.errors));
  return gemma ? j.result.data.map((x) => x.embedding) : j.result.data;
}
const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] ** 2; y += b[i] ** 2; } return d / Math.sqrt(x * y); };
for (const [model, extra, qp, dp] of [['@cf/google/embeddinggemma-2', { dimensions: 256 }, 'task: search result | query: ', 'title: none | text: '], ['@cf/baai/bge-m3', {}, '', '']]) {
  const docs = await embed(model, set.docs.map((d) => dp + d), extra);
  const qs = await embed(model, set.questions.map((q) => qp + q.q), extra);
  let hit = 0; qs.forEach((qv, i) => { const top = docs.map((dv, j) => [cos(qv, dv), j]).sort((a, b) => b[0] - a[0]).slice(0, 5).map((x) => x[1]); if (top.includes(set.questions[i].doc)) hit++; });
  console.log(model, `상위 5개 적중 ${hit}/${qs.length}`);
}
