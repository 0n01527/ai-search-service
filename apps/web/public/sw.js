/* DropMyInfo 서비스 워커 (Day 50)
 * - 화면 껍데기만 캐시한다: index.html(네트워크 우선), /assets/*(파일 이름에 해시가 있어 캐시 우선), 아이콘·매니페스트.
 * - /api/* 는 절대 캐시하지 않는다: 개인 자료가 기기 캐시에 남지 않게, 로그인 상태가 꼬이지 않게.
 * - 안드로이드 "공유 → DropMyInfo"(Web Share Target): POST /share-target 을 여기서 받아
 *   파일·링크를 잠깐 캐시(dmi-share)에 두고 /share 화면으로 보낸다. 화면이 꺼내 저장하고 바로 지운다.
 */
const SHELL = 'dmi-shell-v1';
const SHARE = 'dmi-share';
const PRECACHE = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('dmi-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function receiveShare(request) {
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARE);
    // 이전에 꺼내지 못한 것은 지운다 (한 번에 하나의 공유만)
    for (const k of await cache.keys()) await cache.delete(k);
    const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'size' in f && f.size > 0);
    const meta = { at: Date.now(), title: String(form.get('title') || ''), text: String(form.get('text') || ''), url: String(form.get('url') || ''), files: [] };
    let n = 0;
    for (const f of files.slice(0, 20)) {
      const key = `/__share/${n++}`;
      meta.files.push({ key, name: f.name || `shared-${n}`, type: f.type || 'application/octet-stream', size: f.size });
      await cache.put(key, new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream' } }));
    }
    await cache.put('/__share/meta', new Response(JSON.stringify(meta), { headers: { 'content-type': 'application/json' } }));
    return Response.redirect('/share', 303);
  } catch {
    return Response.redirect('/share?error=1', 303);
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'POST' && url.pathname === '/share-target') { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__share/')) return;

  // 화면 이동: 네트워크 우선, 끊겼으면 캐시한 껍데기(SPA라 index.html 하나로 모든 경로를 그린다)
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && res.headers.get('content-type')?.includes('text/html')) (await caches.open(SHELL)).put('/', res.clone());
        return res;
      } catch {
        return (await caches.match('/')) || Response.error();
      }
    })());
    return;
  }
  // 해시가 붙은 빌드 파일·아이콘: 캐시 우선
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest') {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { const c = await caches.open(SHELL); await c.put(req, res.clone()); await trim(c, 80); }
      return res;
    })());
  }
});

/** 배포할 때마다 해시가 바뀐 파일이 쌓이지 않게: 오래된 것부터 지운다 */
async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) if (new URL(k.url).pathname !== '/') await cache.delete(k);
}
