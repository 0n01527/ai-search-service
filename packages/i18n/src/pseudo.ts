/**
 * 가짜 언어 (Day 51): 영어 문구를 길게 늘리고 글자를 바꿔, 화면이 넘치거나 번역이 빠진 곳(그대로 보이는 영어)을 찾는다.
 * ICU 문법은 그대로 둔다: {name} 자리표시, {n, plural, one {# item} other {…}} 안의 글만 바꾸고 키워드·#·숫자 형식은 건드리지 않는다.
 */
const MAP: Record<string, string> = {
  a: 'á', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'í', j: 'ĵ', k: 'ķ', l: 'ľ', m: 'ɱ', n: 'ñ', o: 'ó', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž',
  A: 'Á', B: 'Ɓ', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Í', J: 'Ĵ', K: 'Ķ', L: 'Ľ', M: 'Ṁ', N: 'Ñ', O: 'Ó', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Ú', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};
const accent = (s: string) => s.replace(/[A-Za-z]/gu, (c) => MAP[c] ?? c);

/** 글자 수를 약 40% 늘린다 (독일어·러시아어 번역에서 흔한 길이) */
function inflate(text: string): string {
  const letters = text.replace(/\s/gu, '').length;
  if (!letters) return text;
  const pad = Math.max(1, Math.round(letters * 0.4));
  return `${accent(text)} ${'·'.repeat(pad)}`;
}

/** ICU 메시지 하나를 가짜 언어로. 바깥 글만 늘리고 괄호로 감싼다 */
export function pseudoMessage(msg: string): string {
  let i = 0;
  const body = (stopAtBrace: boolean): string => {
    let out = '', lit = '';
    const flush = () => { out += lit ? inflateKeepEdges(lit) : ''; lit = ''; };
    while (i < msg.length) {
      const c = msg[i]!;
      if (c === "'" && (msg[i + 1] === '{' || msg[i + 1] === '}' || msg[i + 1] === "'")) {
        // ICU 따옴표 이스케이프는 그대로
        const end = msg.indexOf("'", i + 1);
        lit += msg.slice(i, end < 0 ? msg.length : end + 1);
        i = end < 0 ? msg.length : end + 1;
        continue;
      }
      if (c === '}' && stopAtBrace) break;
      if (c === '#' ) { flush(); out += '#'; i++; continue; }
      if (c === '{') { flush(); out += argument(); continue; }
      // 서식 태그(<b>…</b>)는 그대로
      const tag = c === '<' ? msg.slice(i).match(/^<\/?[a-zA-Z][\w-]*>/u) : null;
      if (tag) { flush(); out += tag[0]; i += tag[0].length; continue; }
      lit += c; i++;
    }
    flush();
    return out;
  };
  const argument = (): string => {
    // { 이름 [, 형식 [, 스타일 또는 선택지]] }
    const start = i; i++;
    let depth = 1, j = i;
    const head = msg.slice(i).match(/^\s*([\w.]+)\s*(?:,\s*(\w+)\s*)?(,)?/u);
    if (!head) { // 알 수 없는 꼴: 짝이 맞는 }까지 그대로
      while (j < msg.length && depth) { if (msg[j] === '{') depth++; else if (msg[j] === '}') depth--; j++; }
      i = j; return msg.slice(start, j);
    }
    const type = head[2];
    if (type === 'plural' || type === 'select' || type === 'selectordinal') {
      i += head[0].length;
      let out = msg.slice(start, i);
      // 선택지: 키워드 {메시지} …
      while (i < msg.length) {
        const ws = msg.slice(i).match(/^\s*/u)![0]; out += ws; i += ws.length;
        if (msg[i] === '}') { i++; return `${out}}`; }
        const key = msg.slice(i).match(/^(=?[\w-]+|offset:\s*\d+)\s*/u);
        if (!key) break;
        out += key[0]; i += key[0].length;
        if (key[0].startsWith('offset')) continue;
        if (msg[i] !== '{') break;
        i++;
        out += `{${body(true)}}`;
        i++; // }
      }
      return out;
    }
    // 단순 자리표시나 number/date: 그대로
    while (j < msg.length && depth) { if (msg[j] === '{') depth++; else if (msg[j] === '}') depth--; j++; }
    i = j;
    return msg.slice(start, j);
  };
  return `⟦${body(false)}⟧`;
}

/** 앞뒤 공백은 그대로 두고 가운데 글만 늘린다 (자리표시 사이 띄어쓰기 보존) */
function inflateKeepEdges(s: string): string {
  const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/u)!;
  return m[2] ? `${m[1]}${inflate(m[2])}${m[3]}` : s;
}

export function pseudoCatalog(source: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(source).map(([k, v]) => [k, pseudoMessage(v)]));
}
