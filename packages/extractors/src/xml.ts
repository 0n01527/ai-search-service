/** 의존성 없는 가벼운 XML 도구. Web Worker에는 DOMParser가 없어 직접 다룬다 */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (_, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? _;
  });
}

/** 같은 이름의 바깥쪽 요소들을 순서대로 (중첩은 깊이를 세서 건너뛴다) */
export function elements(xml: string, tag: string): string[] {
  const out: string[] = [];
  const open = new RegExp(`<${tag}(?=[\\s>/])[^>]*?(/?)>`, 'gu');
  let m: RegExpExecArray | null;
  while ((m = open.exec(xml))) {
    if (m[1] === '/') { out.push(m[0]); continue; }
    let depth = 1;
    const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*?(/?)>`, 'gu');
    re.lastIndex = open.lastIndex;
    let n: RegExpExecArray | null;
    let end = -1;
    while ((n = re.exec(xml))) {
      if (n[2] === '/') continue;
      depth += n[1] === '/' ? -1 : 1;
      if (depth === 0) { end = re.lastIndex; break; }
    }
    if (end < 0) break;
    out.push(xml.slice(m.index, end));
    open.lastIndex = end;
  }
  return out;
}

export function attr(xml: string, tag: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?=[\\s/>])[^>]*\\s${name}="([^"]*)"`, 'u'));
  return m ? decodeEntities(m[1]!) : undefined;
}
export function textOf(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}(?=[\\s>])[^>]*>([\\s\\S]*?)</${tag}>`, 'u'));
  return m ? decodeEntities(m[1]!).trim() : undefined;
}
