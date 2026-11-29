import type { Locator } from '../domain/types';

/**
 * 유튜브 링크 알아보기와 자막 조각 (FR-04, Day 55).
 * 자막은 비공식 경로라 언제든 막힐 수 있다: 못 받으면 제목·설명만 저장하는 것이 정상 경로다.
 */
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const ID = /^[A-Za-z0-9_-]{11}$/u;

export function youtubeId(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  let id: string | null = null;
  if (host.endsWith('youtu.be')) id = u.pathname.split('/')[1] ?? null;
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(shorts|live|embed|v)\/([^/?#]+)/u);
    if (m) id = m[2]!;
  }
  return id && ID.test(id) ? id : null;
}

/** 링크의 시작 시각(t=1m30s, t=90)을 초로 */
export function youtubeStart(raw: string): number | null {
  try {
    const t = new URL(raw).searchParams.get('t') ?? new URL(raw).searchParams.get('start');
    if (!t) return null;
    if (/^\d+$/u.test(t)) return +t;
    const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/u);
    return m && (m[1] || m[2] || m[3]) ? (+(m[1] ?? 0)) * 3600 + (+(m[2] ?? 0)) * 60 + +(m[3] ?? 0) : null;
  } catch { return null; }
}

export const watchUrl = (id: string, sec?: number) => `https://www.youtube.com/watch?v=${id}${sec ? `&t=${Math.floor(sec)}s` : ''}`;

/** 03:12, 1:02:03 */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}

export interface CaptionLine { startMs: number; text: string }

/**
 * 자막 줄을 검색 조각으로: 약 60초 또는 480자마다 끊고, 위치는 그 조각이 시작하는 시각.
 * 자동 자막의 겹치는 줄(앞 줄이 다음 줄에 다시 나오는 것)은 한 번만.
 */
export function captionBlocks(lines: CaptionLine[], opts: { windowMs?: number; size?: number } = {}): { text: string; locator: Locator }[] {
  const win = opts.windowMs ?? 60_000, size = opts.size ?? 480;
  const out: { text: string; locator: Locator }[] = [];
  let start = -1, buf = '', prev = '';
  const flush = () => { if (buf.trim()) out.push({ text: buf.trim(), locator: { time: clock(start) } }); buf = ''; start = -1; };
  for (const l of [...lines].sort((a, b) => a.startMs - b.startMs)) {
    const t = l.text.replace(/\s+/gu, ' ').replace(/^\[[^\]]*\]$/u, '').trim();
    if (!t || t === prev) continue;
    prev = t;
    if (start >= 0 && (l.startMs - start >= win || buf.length + t.length > size)) flush();
    if (start < 0) start = l.startMs;
    buf += (buf ? ' ' : '') + t;
  }
  flush();
  return out;
}
