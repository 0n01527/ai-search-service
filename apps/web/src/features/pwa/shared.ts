import type { Source } from '../ingest/queue';

/**
 * 안드로이드 "공유 → DropMyInfo"로 받은 것 (Web Share Target, Day 50).
 * 서비스 워커(public/sw.js)가 캐시 `dmi-share`에 넣어 두면, 화면이 한 번 꺼내고 바로 지운다.
 */
export interface SharedPayload { title: string; text: string; url: string; files: File[] }
export interface SharedInbox { take(): Promise<SharedPayload | null> }

const CACHE = 'dmi-share';

export function cacheSharedInbox(): SharedInbox {
  return {
    async take() {
      if (typeof caches === 'undefined') return null;
      const cache = await caches.open(CACHE);
      const metaRes = await cache.match('/__share/meta');
      if (!metaRes) return null;
      const meta = (await metaRes.json()) as { title: string; text: string; url: string; files: { key: string; name: string; type: string }[] };
      const files: File[] = [];
      for (const f of meta.files) {
        const r = await cache.match(f.key);
        if (r) files.push(new File([await r.blob()], f.name, { type: f.type }));
      }
      for (const k of await cache.keys()) await cache.delete(k);
      return { title: meta.title, text: meta.text, url: meta.url, files };
    },
  };
}

const URL_RE = /https?:\/\/[^\s<>"']+/u;

/** 공유받은 것을 넣을 거리로: 파일 → 파일, 링크 → 링크(앱들이 text에 링크를 넣는 경우가 많다), 나머지 글 → 메모 */
export function sourcesFromShare(p: SharedPayload): Source[] {
  const out: Source[] = p.files.map((file) => ({ type: 'file' as const, file }));
  const link = p.url.trim() || p.text.match(URL_RE)?.[0] || '';
  if (link) out.push({ type: 'url', url: link.replace(/[).,]+$/u, '') });
  const rest = (p.url.trim() ? p.text : p.text.replace(URL_RE, '')).trim();
  // 링크만 있는 공유에서 앞에 붙은 제목은 버린다 (링크를 받으면 제목은 서버가 가져온다)
  if (rest && (!link || rest.length > 80)) out.push({ type: 'text', text: rest, title: p.title.trim() || undefined });
  return out;
}

/** 프로덕션 빌드에서만 서비스 워커를 붙인다 (개발 서버의 즉시 새로 고침을 방해하지 않게) */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => { void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {}); });
}
