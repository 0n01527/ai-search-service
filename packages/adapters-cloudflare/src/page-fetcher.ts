import { checkPublicUrl } from '@dmi/core';
import type { PageFetcher } from '@dmi/core';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const SKIP = 'script,style,noscript,template,svg,canvas,iframe,nav,footer,header,aside,form,button,select,[aria-hidden="true"],[hidden]';
const BLOCK = new Set(['p', 'div', 'section', 'article', 'main', 'li', 'tr', 'br', 'pre', 'blockquote', 'figcaption', 'dd', 'dt', 'table', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

/**
 * 페이지 받기 (HTMLRewriter로 본문·제목 추출). 리다이렉트는 직접 따라가며 매 단계 주소를 다시 검사한다(SSRF).
 * 크기 2MB, 시간 8초 상한. 본문은 <article>·<main>이 충분히 길면 그 안만 쓴다.
 */
export function htmlRewriterFetcher(fetchFn: typeof fetch = fetch, opts: { timeoutMs?: number } = {}): PageFetcher {
  return {
    async fetchPage(raw) {
      let url = raw;
      let res: Response | null = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const c = checkPublicUrl(url);
        if (!c.ok) throw new Error(`blocked:${c.reason}`);
        res = await fetchFn(c.url.toString(), {
          redirect: 'manual',
          headers: { 'user-agent': 'DropMyInfoBot/1.0 (+personal archive)', accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' },
          signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
        });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          url = new URL(res.headers.get('location')!, c.url).toString();
          continue;
        }
        break;
      }
      if (!res || !res.ok) throw new Error(`http:${res?.status ?? 0}`);
      const len = Number(res.headers.get('content-length') ?? 0);
      if (len > MAX_BYTES) throw new Error('too_large');
      const mime = (res.headers.get('content-type') ?? 'text/html').split(';')[0]!.trim().toLowerCase();
      const body = await readCapped(res, MAX_BYTES);
      if (mime === 'text/plain') { const text = decodeBody(body, res.headers.get('content-type')); return { finalUrl: url, title: '', text, html: '', mime }; }
      if (!mime.includes('html')) throw new Error(`mime:${mime}`);
      const html = decodeBody(body, res.headers.get('content-type'));
      const parsed = await extractFromHtml(html);
      return { finalUrl: url, title: parsed.title, text: parsed.text, html, mime };
    },
  };
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel(); throw new Error('too_large'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function decodeBody(b: Uint8Array, contentType: string | null): string {
  const head = new TextDecoder('latin1').decode(b.subarray(0, 2048));
  const cs = (contentType?.match(/charset=([\w-]+)/iu)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/iu)?.[1] ?? 'utf-8').toLowerCase();
  try { return new TextDecoder(cs === 'ks_c_5601-1987' || cs === 'cp949' ? 'euc-kr' : cs).decode(b); } catch { return new TextDecoder('utf-8').decode(b); }
}

/** HTMLRewriter로 제목·본문을 뽑는다 (Workers 내장, 스트리밍이라 CPU가 적게 든다) */
export async function extractFromHtml(html: string): Promise<{ title: string; text: string }> {
  let title = '', ogTitle = '', description = '';
  let all = '', main = '';
  let skip = 0, inMain = 0, inTitle = 0, heading = 0;
  const push = (s: string) => { all += s; if (inMain) main += s; };
  const rw = new HTMLRewriter()
    .on('title', { element(e) { inTitle++; e.onEndTag(() => { inTitle--; }); }, text(t) { title += t.text; } })
    .on('meta', { element(e) {
      const p = (e.getAttribute('property') ?? e.getAttribute('name') ?? '').toLowerCase();
      const c = e.getAttribute('content') ?? '';
      if (p === 'og:title') ogTitle = c;
      if (p === 'description' || p === 'og:description') description ||= c;
    } })
    .on(SKIP, { element(e) { skip++; e.onEndTag(() => { skip--; }); } })
    .on('article, main, [role="main"]', { element(e) { inMain++; e.onEndTag(() => { inMain--; }); } })
    .on('*', { element(e) {
      const tag = e.tagName.toLowerCase();
      if (!BLOCK.has(tag)) return;
      const h = /^h[1-6]$/u.test(tag) ? Number(tag[1]) : 0;
      if (!skip) push(h ? `\n\n${'#'.repeat(Math.min(h, 3))} ` : '\n\n');
      if (h) heading++;
      try { e.onEndTag(() => { if (h) heading--; if (!skip) push('\n\n'); }); } catch { /* 빈 요소 */ }
    } })
    .onDocument({ text(t) { if (!skip && !inTitle && t.text) push(t.text.replace(/\s+/gu, ' ')); } });
  await rw.transform(new Response(html)).text();
  void heading;
  const clean = (s: string) => decodeEntities(s).split('\n').map((l) => l.replace(/\s+/gu, ' ').trim()).join('\n').replace(/\n{3,}/gu, '\n\n').replace(/^(#+ )\n+/gmu, '').trim();
  const mainText = clean(main);
  let text = mainText.length >= 300 ? mainText : clean(all);
  // 한두 글자짜리 줄(메뉴 조각)은 버린다
  text = text.split('\n\n').filter((p) => p.replace(/^#+\s*/u, '').length >= 2 && p !== '#').join('\n\n');
  if (description && !text.includes(description.slice(0, 40))) text = `${decodeEntities(description)}\n\n${text}`;
  return { title: decodeEntities((ogTitle || title).replace(/\s+/gu, ' ').trim()), text: text.slice(0, 200_000) };
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/giu, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[e.toLowerCase()] ?? m;
  });
}
