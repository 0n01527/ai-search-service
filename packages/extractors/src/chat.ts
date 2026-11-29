import type { ExtractBlock, ExtractResult } from './types';

/**
 * 카카오톡 대화 내보내기(.txt) 파서 (FR-04, Day 54).
 * 기기마다 모양이 다르다 (2024~2026년 내보내기 기준):
 *  - 안드로이드: "2026년 11월 20일 오후 3:05, 민아 : 메시지"
 *  - 아이폰:     "2026. 11. 20. 오후 3:05, 민아 : 메시지"
 *  - PC(윈도·맥): 날짜 줄 "--------------- 2026년 11월 20일 금요일 ---------------" 다음 "[민아] [오후 3:05] 메시지"
 *  - 영어:       "Nov 20, 2026, 3:05 PM, Mina : message" / "November 20, 2026 at 3:05 PM, Mina : message" / PC "[Mina] [3:05 PM] message"
 * 여러 줄 메시지는 다음 메시지가 나올 때까지 이어 붙인다. 시스템 줄(들어옴·나감·날짜)은 건너뛴다.
 */
export interface ChatMessage { at: string; sender: string; text: string }
export interface ParsedChat { title: string | null; savedAt: string | null; participants: string[]; messages: ChatMessage[] }

export function looksLikeKakao(text: string): boolean {
  return /^(.{0,60}(님과 카카오톡 대화|카카오톡 대화)|Talk_\d{4}\.|KakaoTalk Chats with |.{0,60} 님과 카카오톡 대화)/mu.test(text.slice(0, 400));
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (ampm: string | undefined, h: number, m: number) => {
  let hh = h;
  const pm = ampm && /오후|pm/iu.test(ampm), am = ampm && /오전|am/iu.test(ampm);
  if (pm && hh < 12) hh += 12;
  if (am && hh === 12) hh = 0;
  return `${pad(hh)}:${pad(m)}`;
};
const ymd = (y: number, mo: number, d: number) => `${y}-${pad(mo)}-${pad(d)}`;

// 줄 앞의 날짜·시각 + 보낸 사람
const RE_ANDROID = /^(\d{4})년 (\d{1,2})월 (\d{1,2})일 (오전|오후) (\d{1,2}):(\d{2}), (.+?) : ([\s\S]*)$/u;
const RE_IOS = /^(\d{4})\. (\d{1,2})\. (\d{1,2})\. (오전|오후)? ?(\d{1,2}):(\d{2}), (.+?) : ([\s\S]*)$/u;
const RE_EN = /^([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})(?:,| at) (\d{1,2}):(\d{2}) ?(AM|PM)?, (.+?) : ([\s\S]*)$/iu;
const RE_EN_DMY = /^(\d{1,2}) ([A-Za-z]{3,9}) (\d{4}) at (\d{1,2}):(\d{2})(?: ?(AM|PM))?, (.+?) : ([\s\S]*)$/iu;
const RE_PC = /^\[(.+?)\] \[(오전|오후|AM|PM)? ?(\d{1,2}):(\d{2}) ?(AM|PM)?\] ([\s\S]*)$/iu;
const RE_PC_DAY = /^-{5,}\s*(?:(\d{4})년 (\d{1,2})월 (\d{1,2})일|[A-Za-z]+, ([A-Za-z]+) (\d{1,2}), (\d{4})).*-{5,}\s*$/u;
const RE_DAY_LINE = /^(\d{4})년 (\d{1,2})월 (\d{1,2})일 [월화수목금토일]요일$|^[A-Za-z]+, ([A-Za-z]+) (\d{1,2}), (\d{4})$/u;
/** 날짜·시각으로 시작하지만 " : "가 없는 줄 = 들어옴·나감·초대 같은 시스템 줄 */
const RE_STAMP = /^(\d{4}년 \d{1,2}월 \d{1,2}일 (오전|오후) \d{1,2}:\d{2}, |\d{4}\. \d{1,2}\. \d{1,2}\. (오전|오후)? ?\d{1,2}:\d{2}, |[A-Za-z]{3,9}\.? \d{1,2}, \d{4}(,| at) \d{1,2}:\d{2})/u;
/** 내용이 없는 자리표시 메시지 */
const RE_MEDIA = /^(사진|이모티콘|동영상|파일|삭제된 메시지입니다\.|Photo|Emoticon|Video|File|This message was deleted\.)( \d+장)?$/u;

export function parseKakao(raw: string): ParsedChat | null {
  const text = raw.replace(/\r\n?/gu, '\n').replace(/^\uFEFF/u, '');
  const lines = text.split('\n');
  if (!looksLikeKakao(text)) return null;
  const title = (lines[0] ?? '').replace(/\s*님과 카카오톡 대화.*$|^KakaoTalk Chats with\s*/u, '').trim() || null;
  const saved = text.match(/(저장한 날짜|Date Saved)\s*:\s*(.+)/u)?.[2]?.trim() ?? null;
  const messages: ChatMessage[] = [];
  let day: string | null = null;
  let cur: ChatMessage | null = null;
  const start = (at: string, sender: string, body: string) => {
    if (cur) messages.push(cur);
    cur = { at, sender: sender.trim(), text: body };
  };
  for (let k = 1; k < lines.length; k++) {
    const line = lines[k]!;
    let m: RegExpMatchArray | null;
    if ((m = line.match(RE_PC_DAY))) {
      day = m[1] ? ymd(+m[1], +m[2]!, +m[3]!) : ymd(+m[6]!, MONTHS[m[4]!.slice(0, 3).toLowerCase()] ?? 1, +m[5]!);
      if (cur) { messages.push(cur); cur = null; }
      continue;
    }
    if ((m = line.match(RE_ANDROID))) { start(`${ymd(+m[1]!, +m[2]!, +m[3]!)} ${hm(m[4], +m[5]!, +m[6]!)}`, m[7]!, m[8]!); continue; }
    if ((m = line.match(RE_IOS))) { start(`${ymd(+m[1]!, +m[2]!, +m[3]!)} ${hm(m[4], +m[5]!, +m[6]!)}`, m[7]!, m[8]!); continue; }
    if ((m = line.match(RE_EN))) { const mo = MONTHS[m[1]!.slice(0, 3).toLowerCase()]; if (mo) { start(`${ymd(+m[3]!, mo, +m[2]!)} ${hm(m[6], +m[4]!, +m[5]!)}`, m[7]!, m[8]!); continue; } }
    if ((m = line.match(RE_EN_DMY))) { const mo = MONTHS[m[2]!.slice(0, 3).toLowerCase()]; if (mo) { start(`${ymd(+m[3]!, mo, +m[1]!)} ${hm(m[6], +m[4]!, +m[5]!)}`, m[7]!, m[8]!); continue; } }
    if (day && (m = line.match(RE_PC))) { start(`${day} ${hm(m[2] ?? m[5], +m[3]!, +m[4]!)}`, m[1]!, m[6]!); continue; }
    if (RE_STAMP.test(line)) { if (cur) { messages.push(cur); cur = null; } continue; }
    if ((m = line.match(RE_DAY_LINE))) {
      day = m[1] ? ymd(+m[1], +m[2]!, +m[3]!) : ymd(+m[6]!, MONTHS[m[4]!.slice(0, 3).toLowerCase()] ?? 1, +m[5]!);
      if (cur) { messages.push(cur); cur = null; }
      continue;
    }
    // 이어지는 줄 (여러 줄 메시지). 머리글·시스템 줄은 버린다
    if (cur) { (cur as ChatMessage).text += `\n${line}`; continue; }
  }
  if (cur) messages.push(cur);
  const clean = messages
    .map((x) => ({ ...x, text: x.text.replace(/\s+$/u, '') }))
    .filter((x) => x.text && !RE_MEDIA.test(x.text.trim()));
  if (!clean.length) return null;
  const participants = [...new Set(clean.map((x) => x.sender))];
  return { title, savedAt: saved, participants, messages: clean };
}

const minutes = (at: string) => { const [d, t] = at.split(' '); return Date.parse(`${d}T${t}:00Z`) / 60000; };

/**
 * 대화 묶음: 같은 날 30분 안에 이어진 말들을 한 조각으로 (약 500자). 근거에 "언제·누가"가 보이게
 * 위치 = { time: 첫 말 시각, section: 말한 사람들 }.
 */
export function chatBlocks(c: ParsedChat, opts: { size?: number; gapMin?: number } = {}): ExtractBlock[] {
  const size = opts.size ?? 480, gap = opts.gapMin ?? 30;
  const out: ExtractBlock[] = [];
  let group: ChatMessage[] = [];
  const flush = () => {
    if (!group.length) return;
    const who = [...new Set(group.map((m) => m.sender))].slice(0, 4).join(', ');
    out.push({ text: group.map((m) => `${m.sender}: ${m.text}`).join('\n'), locator: { time: group[0]!.at, section: who } });
    group = [];
  };
  for (const m of c.messages) {
    const last = group[group.length - 1];
    const len = group.reduce((s, x) => s + x.sender.length + x.text.length + 3, 0);
    if (last && (last.at.slice(0, 10) !== m.at.slice(0, 10) || minutes(m.at) - minutes(last.at) > gap || len + m.text.length > size)) flush();
    group.push(m);
  }
  flush();
  return out;
}

export function kakaoResult(text: string): ExtractResult | null {
  const c = parseKakao(text);
  if (!c) return null;
  const last = c.messages[c.messages.length - 1]!;
  const title = c.title ? `${c.title} 카카오톡 대화` : undefined;
  const header = `${c.title ?? '카카오톡 대화'} · ${c.participants.join(', ')} · ${c.messages[0]!.at} ~ ${last.at} · ${c.messages.length}`;
  return { title, kind: 'chat', blocks: [{ text: header, locator: { section: c.participants.slice(0, 4).join(', ') } }, ...chatBlocks(c)], docDate: last.at.slice(0, 10) };
}
