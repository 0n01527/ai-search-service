/**
 * 시연판(VITE_DEMO=1): 서버 없이 한 페이지로 돌려 보는 판. 가짜 API에 로그인된 채로 가상의 공고·경험 자료를 넣어 둔다.
 * 자료는 scripts/demo/data/career/ 의 시연 파일 그대로 (사진·개인 자료 없음). 넣은 것은 새로고침하면 처음으로 돌아간다.
 */
import type { ApiClient } from './api/client';

const files = import.meta.glob('../../../scripts/demo/data/career/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export async function seedDemo(api: ApiClient) {
  let k = 0;
  for (const [path, text] of Object.entries(files).sort(([a], [b]) => (a.includes('공고') === b.includes('공고') ? a.localeCompare(b) : a.includes('공고') ? -1 : 1))) {
    const fileName = path.split('/').pop()!;
    k++;
    await api.items.create({
      meta: { fileName, mime: fileName.endsWith('.md') ? 'text/markdown' : 'text/plain', size: text.length, sha256: k.toString(16).padStart(64, '0'), kind: 'text', textLength: text.length },
      chunks: [{ text }], storeOriginal: false, purpose: fileName.startsWith('공고') ? 'posting' : fileName.startsWith('메모') ? 'other' : 'experience',
    });
  }
  // 지원 현황이 비어 보이지 않게: 한 곳은 지원, 한 곳은 서류 합격으로
  const cards = await api.career.postings();
  if (cards[1]) await api.career.move(cards[1].posting.itemId, 'applied');
  if (cards[2]) { await api.career.move(cards[2].posting.itemId, 'applied'); await api.career.move(cards[2].posting.itemId, 'document_passed'); }
}
