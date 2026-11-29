import type { VideoFetcher, VideoInfo } from '@dmi/core';

/**
 * 유튜브 정보 (Day 55). 세 단계, 뒤 단계는 실패해도 괜찮다:
 *  1) oEmbed(공식, 키 없음): 제목·채널 — 이것도 안 되면 오류(링크만 남김)
 *  2) InnerTube /player (비공식, ANDROID 클라이언트): 설명·길이·자막 트랙 목록
 *  3) 자막 트랙 받기 (json3 또는 XML). 2025년 말부터 웹 클라이언트 자막에는 PoToken이 필요해 비어 올 수 있다 → captions: null
 * 키·쿠키·로그인은 쓰지 않는다. 각 요청 8초, 2MB 상한.
 */
const UA_ANDROID = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip';
const ANDROID_CLIENT = { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 34, osName: 'Android', osVersion: '14' };
const MAX = 2 * 1024 * 1024;

export interface CaptionTrack { baseUrl: string; languageCode: string; kind?: string; name?: string }

/** 원하는 언어의 사람 자막 → 그 언어 자동 자막 → 아무 사람 자막 → 아무 자막 */
export function pickTrack(tracks: CaptionTrack[], langs: string[]): CaptionTrack | null {
  const base = (c: string) => c.toLowerCase().split('-')[0];
  for (const l of langs) { const t = tracks.find((x) => base(x.languageCode) === l && x.kind !== 'asr'); if (t) return t; }
  for (const l of langs) { const t = tracks.find((x) => base(x.languageCode) === l); if (t) return t; }
  return tracks.find((x) => x.kind !== 'asr') ?? tracks[0] ?? null;
}

const unescape = (s: string) => s.replace(/&amp;/gu, '&').replace(/&lt;/gu, '<').replace(/&gt;/gu, '>').replace(/&quot;/gu, '"').replace(/&#39;/gu, "'").replace(/&#(\d+);/gu, (_m, n: string) => String.fromCodePoint(+n));

/** fmt=json3: { events: [{ tStartMs, segs: [{ utf8 }] }] } */
export function parseJson3(body: string): { startMs: number; text: string }[] {
  const j = JSON.parse(body) as { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] };
  return (j.events ?? []).filter((e) => e.segs?.length).map((e) => ({ startMs: e.tStartMs ?? 0, text: e.segs!.map((s) => s.utf8 ?? '').join('').replace(/\n/gu, ' ').trim() })).filter((x) => x.text);
}

/** 예전 XML: <text start="1.2" dur="3">…</text> 또는 srv3 <p t="1200" d="3000">…</p> */
export function parseTimedTextXml(body: string): { startMs: number; text: string }[] {
  const out: { startMs: number; text: string }[] = [];
  for (const m of body.matchAll(/<text start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/gu)) out.push({ startMs: Math.round(parseFloat(m[1]!) * 1000), text: unescape(m[2]!.replace(/<[^>]+>/gu, '')).trim() });
  if (!out.length) for (const m of body.matchAll(/<p t="(\d+)"[^>]*>([\s\S]*?)<\/p>/gu)) out.push({ startMs: +m[1]!, text: unescape(m[2]!.replace(/<[^>]+>/gu, '')).trim() });
  return out.filter((x) => x.text);
}

async function capped(res: Response): Promise<string> {
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX) throw new Error('too_large');
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX) throw new Error('too_large');
  return new TextDecoder().decode(buf);
}

export function youtubeFetcher(fetchFn: typeof fetch = fetch, opts: { timeoutMs?: number } = {}): VideoFetcher {
  const t = () => AbortSignal.timeout(opts.timeoutMs ?? 8000);
  return {
    async youtube(id, langs): Promise<VideoInfo> {
      const watch = `https://www.youtube.com/watch?v=${id}`;
      // 1) 제목·채널
      const o = await fetchFn(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { signal: t(), redirect: 'error' });
      if (!o.ok && o.status !== 401) throw new Error(`oembed:${o.status}`);
      const meta = o.ok ? (JSON.parse(await capped(o)) as { title?: string; author_name?: string }) : {};
      const info: VideoInfo = { title: meta.title ?? '', author: meta.author_name ?? '', description: '', lengthSec: null, captions: null, captionLang: null };
      // 2) 설명·자막 트랙 (실패해도 1)만으로 저장)
      let tracks: CaptionTrack[] = [];
      try {
        const p = await fetchFn('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
          method: 'POST', signal: t(), redirect: 'error',
          headers: { 'content-type': 'application/json', 'user-agent': UA_ANDROID, 'accept-language': `${langs[0] ?? 'en'},en;q=0.8` },
          body: JSON.stringify({ context: { client: { ...ANDROID_CLIENT, hl: langs[0] ?? 'en' } }, videoId: id, contentCheckOk: true, racyCheckOk: true }),
        });
        if (p.ok) {
          const j = JSON.parse(await capped(p)) as {
            videoDetails?: { title?: string; author?: string; shortDescription?: string; lengthSeconds?: string };
            captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: { baseUrl: string; languageCode: string; kind?: string; name?: { simpleText?: string } }[] } };
          };
          const v = j.videoDetails ?? {};
          info.title ||= v.title ?? '';
          info.author ||= v.author ?? '';
          info.description = (v.shortDescription ?? '').slice(0, 5000);
          info.lengthSec = v.lengthSeconds ? +v.lengthSeconds : null;
          tracks = (j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []).map((c) => ({ baseUrl: c.baseUrl, languageCode: c.languageCode, kind: c.kind, name: c.name?.simpleText }));
        }
      } catch { /* 설명·자막 없이 */ }
      // 3) 자막
      const track = pickTrack(tracks, langs);
      if (track) {
        try {
          const u = new URL(track.baseUrl);
          if (u.hostname.endsWith('youtube.com') || u.hostname.endsWith('googlevideo.com')) {
            u.searchParams.set('fmt', 'json3');
            const r = await fetchFn(u.toString(), { signal: t(), redirect: 'error', headers: { 'user-agent': UA_ANDROID } });
            const body = r.ok ? await capped(r) : '';
            const lines = body.trim().startsWith('{') ? parseJson3(body) : parseTimedTextXml(body);
            if (lines.length) { info.captions = lines; info.captionLang = track.languageCode; }
          }
        } catch { /* 자막 없이 */ }
      }
      if (!info.title) throw new Error('no_title');
      return info;
    },
  };
}
