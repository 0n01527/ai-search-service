import type { ExtractBlock, Extractor } from './types';
import { ext } from './types';

/**
 * 이메일(.eml, RFC 5322 + MIME) 파서 (FR-04, Day 54). 브라우저에서 돈다 (P12).
 * - 머리: 제목·보낸 사람·받는 사람·날짜 (=?UTF-8?B?…?= 같은 인코딩된 낱말, EUC-KR 등 문자 집합)
 * - 본문: text/plain을 먼저, 없으면 text/html에서 글만. base64·quoted-printable을 푼다
 * - 첨부: 이름만 목록으로 (filename*=UTF-8''… 포함). 첨부 내용은 따로 올리면 된다
 */
export interface ParsedMail {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string | null;
  body: string;
  attachments: string[];
}

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
function decodeBytes(bytes: Uint8Array, charset: string | undefined): string {
  const cs = (charset ?? 'utf-8').trim().replace(/^"|"$/gu, '').toLowerCase();
  const name = cs === 'ks_c_5601-1987' || cs === 'cp949' || cs === 'x-windows-949' ? 'euc-kr' : cs;
  try { return new TextDecoder(name).decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}
function b64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/=]/gu, '');
  try { return latin1(atob(clean)); } catch { return new Uint8Array(); }
}
function qp(s: string, header = false): Uint8Array {
  const t = (header ? s.replace(/_/gu, ' ') : s).replace(/=\r?\n/gu, '');
  const out: number[] = [];
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (c === '=' && /^[0-9A-Fa-f]{2}$/u.test(t.slice(i + 1, i + 3))) { out.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else out.push(c.charCodeAt(0) & 0xff);
  }
  return new Uint8Array(out);
}

/** RFC 2047 인코딩된 낱말. 붙어 있는 두 낱말 사이 공백은 지운다 */
export function decodeWords(s: string): string {
  // 이어진 낱말은 바이트를 먼저 합친다: 도구가 한 글자(UTF-8 여러 바이트)를 두 낱말로 쪼개기도 한다
  const WORD = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/gu;
  return s.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)(\s+=\?[^?]+\?[BbQq]\?[^?]*\?=)*/gu, (run) => {
    let out = '', cs = '', bytes: number[] = [];
    const flush = () => { if (bytes.length) out += decodeBytes(new Uint8Array(bytes), cs); bytes = []; };
    for (const m of run.matchAll(WORD)) {
      const [, c, enc, data] = m as unknown as [string, string, string, string];
      if (c.toLowerCase() !== cs) { flush(); cs = c.toLowerCase(); }
      bytes.push(...(enc.toUpperCase() === 'B' ? b64(data) : qp(data, true)));
    }
    flush();
    return out;
  });
}

function splitHead(raw: string): { headers: Map<string, string>; body: string } {
  const i = raw.search(/\r?\n\r?\n/u);
  const head = i < 0 ? raw : raw.slice(0, i);
  const body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/u, '');
  const headers = new Map<string, string>();
  // 접힌 줄 펴기
  for (const line of head.replace(/\r?\n[ \t]+/gu, ' ').split(/\r?\n/u)) {
    const m = line.match(/^([\w-]+):\s*(.*)$/u);
    if (m) { const k = m[1]!.toLowerCase(); if (!headers.has(k)) headers.set(k, m[2]!); }
  }
  return { headers, body };
}
const param = (v: string | undefined, name: string): string | undefined => {
  if (!v) return undefined;
  // RFC 2231: name*=UTF-8''%EC%86%8C… (또는 name*0*=…)
  const star = v.match(new RegExp(`${name}\\*(?:0\\*)?=([^;]+)`, 'iu'));
  if (star) {
    const [cs, , enc = ''] = star[1]!.trim().replace(/^"|"$/gu, '').split("'");
    const bytes: number[] = [];
    for (let i = 0; i < enc.length; i++) {
      if (enc[i] === '%' && /^[0-9A-Fa-f]{2}$/u.test(enc.slice(i + 1, i + 3))) { bytes.push(parseInt(enc.slice(i + 1, i + 3), 16)); i += 2; }
      else bytes.push(enc.charCodeAt(i) & 0xff);
    }
    return decodeBytes(new Uint8Array(bytes), cs || 'utf-8');
  }
  const m = v.match(new RegExp(`${name}=("([^"]*)"|[^;\\s]+)`, 'iu'));
  return m ? decodeWords(m[2] ?? m[1]!) : undefined;
};

function decodePart(body: string, headers: Map<string, string>): string {
  const enc = (headers.get('content-transfer-encoding') ?? '').toLowerCase().trim();
  const cs = param(headers.get('content-type'), 'charset');
  if (enc === 'base64') return decodeBytes(b64(body), cs);
  if (enc === 'quoted-printable') return decodeBytes(qp(body), cs);
  return decodeBytes(latin1(body), cs);
}

/** HTML에서 글만 (스크립트·스타일 빼고 문단은 줄바꿈으로) */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/giu, '')
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(p|div|li|tr|h\d|blockquote)>/giu, '\n\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&nbsp;/gu, ' ').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&amp;/gu, '&')
    .replace(/[ \t]+\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
}

export function parseEml(raw: string): ParsedMail {
  const { headers, body } = splitHead(raw);
  const out: ParsedMail = {
    subject: decodeWords(headers.get('subject') ?? '').trim(),
    from: decodeWords(headers.get('from') ?? '').trim(),
    to: decodeWords(headers.get('to') ?? '').trim(),
    cc: decodeWords(headers.get('cc') ?? '').trim(),
    date: null, body: '', attachments: [],
  };
  const d = headers.get('date');
  if (d) { const t = Date.parse(d); if (!Number.isNaN(t)) out.date = new Date(t).toISOString(); }
  let plain: string | null = null, html: string | null = null;
  const walk = (h: Map<string, string>, b: string, depth: number) => {
    const ct = (h.get('content-type') ?? 'text/plain').toLowerCase();
    const disp = (h.get('content-disposition') ?? '').toLowerCase();
    const name = param(h.get('content-disposition'), 'filename') ?? param(h.get('content-type'), 'name');
    if (ct.startsWith('multipart/') && depth < 6) {
      const boundary = param(h.get('content-type'), 'boundary');
      if (!boundary) return;
      const parts = b.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?:--)?\\s*\\r?\\n?`, 'u'));
      for (const p of parts) {
        if (!p.trim()) continue;
        const s = splitHead(p);
        if (!s.headers.size) continue;
        walk(s.headers, s.body, depth + 1);
      }
      return;
    }
    if (disp.startsWith('attachment') || (name && !ct.startsWith('text/'))) { if (name) out.attachments.push(name); return; }
    if (ct.startsWith('message/rfc822')) { const inner = parseEml(b); out.attachments.push(inner.subject || 'message.eml'); return; }
    if (ct.startsWith('text/plain') && plain === null) plain = decodePart(b, h);
    else if (ct.startsWith('text/html') && html === null) html = decodePart(b, h);
  };
  walk(headers, body, 0);
  out.body = (plain ?? (html !== null ? htmlToText(html) : '')).replace(/\r\n?/gu, '\n').trim();
  return out;
}

export const emlExtractor: Extractor = {
  name: 'eml',
  accepts: (n, mime) => ext(n) === 'eml' || mime === 'message/rfc822',
  async extract(data) {
    // 머리는 ASCII라 latin1로 읽고 부분마다 문자 집합으로 푼다
    let raw = '';
    for (let i = 0; i < data.length; i += 0x8000) raw += String.fromCharCode(...data.subarray(i, i + 0x8000));
    const m = parseEml(raw);
    const head = [`제목: ${m.subject}`, `보낸 사람: ${m.from}`, m.to && `받는 사람: ${m.to}`, m.cc && `참조: ${m.cc}`, m.date && `날짜: ${m.date.slice(0, 16).replace('T', ' ')}`].filter(Boolean).join('\n');
    const blocks: ExtractBlock[] = [{ text: head, locator: { section: m.from.replace(/<[^>]*>/gu, '').trim().slice(0, 60) || 'mail' } }];
    for (const para of m.body.split(/\n\s*\n/u)) if (para.trim()) blocks.push({ text: para.trim(), locator: { section: m.subject.slice(0, 80) || 'mail' } });
    if (m.attachments.length) blocks.push({ text: `첨부: ${m.attachments.join(', ')}`, locator: { section: 'attachments' } });
    return { title: m.subject || undefined, kind: 'mail', blocks, docDate: m.date ? m.date.slice(0, 10) : null };
  },
};
