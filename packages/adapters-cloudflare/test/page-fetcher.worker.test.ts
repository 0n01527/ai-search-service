import { htmlRewriterFetcher, extractFromHtml } from '@dmi/adapters-cloudflare';

const ARTICLE = `<!doctype html><html><head><meta charset="utf-8"><title>사이트 | 소켓 기사</title><meta property="og:title" content="UDP 소켓의 경계"><meta name="description" content="UDP와 TCP의 차이를 설명한다."></head>
<body><header><nav><a>홈</a><a>뉴스</a></nav></header>
<main><article><h1>UDP 소켓의 경계</h1><p>UDP는 데이터의 경계가 존재한다. sendto 세 번은 recvfrom 세 번이다.</p><h2>TCP와 비교</h2><p>TCP는 스트림이라 경계가 없다 &amp; 순서가 보장된다.</p>
<script>alert('x')</script><p>${'긴 본문 문장입니다. '.repeat(20)}</p></article></main><footer>저작권 표시</footer></body></html>`;

describe('PageFetcher (HTMLRewriter)', () => {
  it('본문·제목을 뽑고 메뉴·스크립트·꼬리말은 버린다', async () => {
    const r = await extractFromHtml(ARTICLE);
    expect(r.title).toBe('UDP 소켓의 경계');
    expect(r.text).toContain('# UDP 소켓의 경계');
    expect(r.text).toContain('## TCP와 비교');
    expect(r.text).toContain('경계가 없다 & 순서가');
    expect(r.text).not.toMatch(/alert|저작권|뉴스/u);
  });
  it('리다이렉트를 따라가되, 내부망으로 가는 리다이렉트는 거절한다', async () => {
    const calls: string[] = [];
    const fake = (async (input: RequestInfo | URL) => {
      const u = String(input);
      calls.push(u);
      if (u === 'https://a.example.com/x') return new Response(null, { status: 301, headers: { location: '/y' } });
      if (u === 'https://a.example.com/y') return new Response(ARTICLE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      if (u === 'https://bad.example.com/') return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } });
      return new Response('nope', { status: 404 });
    }) as typeof fetch;
    const f = htmlRewriterFetcher(fake);
    const p = await f.fetchPage('https://a.example.com/x');
    expect(p.finalUrl).toBe('https://a.example.com/y');
    expect(p.title).toBe('UDP 소켓의 경계');
    await expect(f.fetchPage('https://bad.example.com/')).rejects.toThrow('blocked:PRIVATE_HOST');
    await expect(f.fetchPage('http://localhost/')).rejects.toThrow('blocked');
    expect(calls).not.toContain('http://169.254.169.254/latest/meta-data');
  });
  it('2MB를 넘는 페이지와 HTML이 아닌 응답은 거절, EUC-KR은 풀어 읽는다', async () => {
    const big = (async () => new Response('x'.repeat(2 * 1024 * 1024 + 10), { headers: { 'content-type': 'text/html' } })) as typeof fetch;
    await expect(htmlRewriterFetcher(big).fetchPage('https://a.example.com/')).rejects.toThrow('too_large');
    const pdf = (async () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })) as typeof fetch;
    await expect(htmlRewriterFetcher(pdf).fetchPage('https://a.example.com/')).rejects.toThrow('mime');
    const euc = new Uint8Array([0x3c, 0x70, 0x3e, 0xc7, 0xd1, 0xb1, 0xdb, 0x20, 0xb1, 0xe2, 0xbb, 0xe7, 0x3c, 0x2f, 0x70, 0x3e]);
    const kr = (async () => new Response(euc, { headers: { 'content-type': 'text/html; charset=euc-kr' } })) as typeof fetch;
    expect((await htmlRewriterFetcher(kr).fetchPage('https://a.example.com/')).text).toContain('한글 기사');
  });
});
