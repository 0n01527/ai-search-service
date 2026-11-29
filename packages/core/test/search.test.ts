import { asCategoryId, asItemId, chunkBlocks, findRanges, highlight, parseQuery, rankFusion } from '@dmi/core';

// 2026-11-25(수) 15:00 KST = 06:00 UTC
const NOW = Date.UTC(2026, 10, 25, 6, 0);
const KST = 9 * 3600_000;
const kst = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - KST;

describe('QueryParser (ko)', () => {
  const p = (q: string) => parseQuery(q, { locale: 'ko', now: NOW });
  it('"지난주"는 고정 시계 기준 지난 월~일 (KST)', () => {
    const r = p('지난주에 받은 소켓 자료');
    expect(r.from).toBe(kst(2026, 11, 16));
    expect(r.to).toBe(kst(2026, 11, 23) - 1);
    expect(r.words).toEqual(['소켓']);
  });
  it('오늘·어제·이번 달·작년', () => {
    expect(p('오늘').from).toBe(kst(2026, 11, 25));
    expect(p('어제 메모').to).toBe(kst(2026, 11, 25) - 1);
    expect(p('이번 달').from).toBe(kst(2026, 11, 1));
    expect(p('지난달').from).toBe(kst(2026, 10, 1));
    expect(p('지난달').to).toBe(kst(2026, 11, 1) - 1);
    expect(p('작년 과제').from).toBe(kst(2025, 1, 1));
  });
  it('최근 N일, N일 전', () => {
    expect(p('최근 7일 회의').from).toBe(kst(2026, 11, 19));
    expect(p('3일 전').from).toBe(kst(2026, 11, 22));
  });
  it('연도 없는 달은 지나간 가장 가까운 그 달', () => {
    expect(p('3월 강의').from).toBe(kst(2026, 3, 1));
    expect(p('12월 일정').from).toBe(kst(2025, 12, 1));
    expect(p('2024년 5월').from).toBe(kst(2024, 5, 1));
  });
  it('종류 말은 필터가 되고 낱말에서 빠진다', () => {
    const r = p('운영체제 발표자료 찾아줘');
    expect(r.kinds).toEqual(['ppt']);
    expect(r.words).toEqual(['운영체제']);
  });
  it('조사를 떼되 2글자 낱말은 지킨다 (떼어도 부분 일치라 손해 없음)', () => {
    expect(p('소켓을 만드는 법').words).toEqual(['소켓', '만드', '법']);
    expect(p('경계').words).toEqual(['경계']);
    expect(p('영상처리에서 경계').words).toEqual(['영상처리', '경계']);
  });
  it('카테고리 이름은 힌트가 된다 (띄어쓰기 무시)', () => {
    const r = parseQuery('네트워크 프로그래밍 과제', { locale: 'ko', now: NOW, categories: [{ id: asCategoryId('c1'), name: '네트워크프로그래밍' }, { id: asCategoryId('c2'), name: '과제' }] });
    expect(r.categoryHint).toBe('c2');
  });
  it('불용어만 있으면 원문으로 의미 검색', () => {
    expect(p('찾아줘').semantic).toBe('찾아줘');
  });
});

describe('QueryParser (en)', () => {
  const p = (q: string) => parseQuery(q, { locale: 'en', now: NOW });
  it('last week / slides', () => {
    const r = p('find the slides about UDP sockets from last week');
    expect(r.kinds).toEqual(['ppt']);
    expect(r.words).toEqual(['udp', 'sockets']);
    expect(r.from).toBe(kst(2026, 11, 16));
  });
  it('last N days, month names', () => {
    expect(p('notes past 3 days').from).toBe(kst(2026, 11, 23));
    expect(p('march lecture').from).toBe(kst(2026, 3, 1));
  });
  it('규칙 없는 언어는 해석하지 않는다', () => {
    // @ts-expect-error 지원하지 않는 언어
    expect(parseQuery('先週 ソケット', { locale: 'ja', now: NOW }).words).toEqual(['先週', 'ソケット']);
  });
});

describe('Chunker', () => {
  it('짧은 같은 쪽 단락은 합치고, 쪽은 넘지 않는다', () => {
    const cs = chunkBlocks([{ text: '가', locator: { page: 1 } }, { text: '나', locator: { page: 1 } }, { text: '다', locator: { page: 2 } }]);
    expect(cs.map((c) => [c.text, c.locator.page])).toEqual([['가\n나', 1], ['다', 2]]);
  });
  it('긴 단락은 약 500자로, 100자쯤 겹쳐 자른다', () => {
    const sentence = '소켓은 네트워크 통신의 끝점이다. ';
    const text = sentence.repeat(80);
    const cs = chunkBlocks([{ text, locator: { slide: 3 } }]);
    expect(cs.length).toBe(4); // 1520자 ÷ 약 400자 간격
    for (const c of cs) {
      expect(c.text.length).toBeLessThanOrEqual(500);
      expect(c.locator).toEqual({ slide: 3 });
    }
    const a = cs[0]!.text, b = cs[1]!.text;
    expect(a.slice(-40)).toContain(b.slice(0, 20).trim().slice(0, 10));
    expect(cs.map((c) => c.ord)).toEqual(cs.map((_, i) => i));
  });
  it('빈 단락은 버린다', () => {
    expect(chunkBlocks([{ text: '  ', locator: {} }])).toEqual([]);
  });
});

describe('RankFusion', () => {
  it('두 목록에 다 나온 항목이 앞선다, 근거는 가장 좋은 조각', () => {
    const i = (s: string) => asItemId(s);
    const f = rankFusion([
      { name: 'keyword', hits: [{ itemId: i('a'), chunkId: 'a1' }, { itemId: i('b'), chunkId: 'b1' }] },
      { name: 'vector', hits: [{ itemId: i('b'), chunkId: 'b2' }, { itemId: i('c'), chunkId: 'c1' }, { itemId: i('b'), chunkId: 'b3' }] },
    ]);
    expect(f.map((x) => x.itemId)).toEqual(['b', 'a', 'c']);
    expect(f[0]!.ranks).toEqual({ keyword: 2, vector: 1 });
    expect(f[0]!.bestChunkId).toBe('b2');
  });
  it('가중치와 boost', () => {
    const i = (s: string) => asItemId(s);
    const f = rankFusion([{ name: 'keyword', hits: [{ itemId: i('a'), chunkId: null }, { itemId: i('b'), chunkId: null }] }], { boost: (id) => (id === 'b' ? 2 : 1) });
    expect(f[0]!.itemId).toBe('b');
  });
});

describe('Highlighter', () => {
  it('맞은 자리를 대소문자 없이 찾고 겹치면 합친다', () => {
    expect(findRanges('UDP 소켓과 udp', ['udp'])).toEqual([{ start: 0, end: 3 }, { start: 8, end: 11 }]);
    expect(findRanges('abcd', ['abc', 'bcd'])).toEqual([{ start: 0, end: 4 }]);
  });
  it('긴 글은 맞은 곳 근처를 발췌하고 범위를 옮긴다', () => {
    const text = 'x '.repeat(200) + '여기 소켓 있다 ' + 'y '.repeat(200);
    const h = highlight(text, ['소켓'], 80);
    expect(h.snippet.length).toBeLessThanOrEqual(80);
    expect(h.prefix && h.suffix).toBe(true);
    const r = h.ranges[0]!;
    expect(h.snippet.slice(r.start, r.end)).toBe('소켓');
  });
});

describe('Chunker 구역', () => {
  it('구역(제목)이 다르면 다른 조각', () => {
    const cs = chunkBlocks([{ text: 'a', locator: { section: '결정' } }, { text: 'b', locator: { section: '결정' } }, { text: 'c', locator: { section: '다음' } }]);
    expect(cs.map((c) => [c.text, c.locator.section])).toEqual([['a\nb', '결정'], ['c', '다음']]);
  });
});

describe('질문 모드 감지 (Day 41)', () => {
  it.each([
    ['RAG 개념 요약해줘', true], ['소켓 경계 정리해 줘', true], ['TCP UDP 비교해줘?', true], ['파이프 설명해 주세요', true],
    ['summarize the meeting notes', true], ['what is a socket?', true], ['UDP in short', true],
    ['소켓 찾아줘', false], ['지난주 강의자료', false], ['정리', false], ['socket notes', false],
  ])('%s → %s', async (q, yes) => {
    const { wantsAnswer } = await import('@dmi/core');
    expect(wantsAnswer(q)).toBe(yes);
  });
});

describe('질문 모드의 말은 검색어에서 빠진다', () => {
  it('ko·en', async () => {
    const { parseQuery } = await import('@dmi/core');
    expect(parseQuery('RAG 개념 요약해줘', { locale: 'ko', now: 0, categories: [] }).words).toEqual(['rag', '개념']);
    expect(parseQuery('소켓 경계 정리해 줘', { locale: 'ko', now: 0, categories: [] }).words).toEqual(['소켓', '경계']);
    expect(parseQuery('summarize the meeting', { locale: 'en', now: 0, categories: [] }).words).toEqual(['meeting']);
  });
});

describe('종류 낱말은 내용과 헷갈리지 않는 것만 (Day 57 E2E 회귀)', () => {
  it('message·page·word·표·대화·발표 같은 말은 검색어로 남고 종류 필터가 되지 않는다', () => {
    const en = parseQuery('Does a UDP socket keep message boundaries?', { locale: 'en', now: NOW });
    expect(en.kinds ?? []).toEqual([]);
    expect(en.words).toEqual(expect.arrayContaining(['message', 'boundaries']));
    expect(parseQuery('word count limit on the essay page', { locale: 'en', now: NOW }).kinds ?? []).toEqual([]);
    for (const q of ['발표 준비 회의록', '대화 상자 구현', '시간표 정리', '웹 소켓 기사']) expect(parseQuery(q, { locale: 'ko', now: NOW }).kinds ?? [], q).toEqual([]);
    // 분명한 종류 말은 그대로
    expect(parseQuery('카톡 과제 마감', { locale: 'ko', now: NOW }).kinds).toEqual(['chat']);
    expect(parseQuery('socket slides', { locale: 'en', now: NOW }).kinds).toEqual(['ppt']);
  });
});
