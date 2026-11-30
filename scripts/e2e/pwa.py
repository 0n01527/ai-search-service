"""PWA 확인 (Day 50): 매니페스트·아이콘, 서비스 워커 설치, 오프라인 껍데기, 안드로이드 공유(Web Share Target) 흐름.
쓰는 법: python3 scripts/e2e/pwa.py http://127.0.0.1:4173   (VITE_API=mock 빌드를 vite preview로)
실제 안드로이드 공유 시트는 노트북·휴대폰에서 (docs/laptop-todo.md)."""
import json, sys
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
report = {}
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='ko-KR', has_touch=True, is_mobile=True)
    pg = ctx.new_page()
    pg.goto(f'{base}/login'); pg.wait_for_selector('form')
    pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('button.primary')
    pg.wait_for_selector('.search input')
    # 1. 매니페스트·아이콘
    m = pg.evaluate("fetch('/manifest.webmanifest').then(r => r.json())")
    icons = [pg.evaluate(f"fetch('{i['src']}').then(r => r.status)") for i in m['icons']]
    report['manifest'] = {'name': m['name'], 'icons': icons, 'share_target': m['share_target']['action']}
    assert all(s == 200 for s in icons), icons
    # 2. 서비스 워커가 페이지를 맡을 때까지
    # (새로 고치면 가짜 API 상태가 사라지므로 clients.claim()으로 바로 맡는지 본다)
    pg.evaluate("navigator.serviceWorker.ready")
    pg.wait_for_function("!!navigator.serviceWorker.controller", timeout=10000)
    report['sw_controls'] = True
    assert report['sw_controls']
    # 3. 공유: 안드로이드가 하는 것처럼 multipart POST → 303 → /share → 홈에 처리 카드
    status = pg.evaluate("""async () => {
      const f = new FormData();
      f.append('title', '공유 테스트');
      f.append('text', '네트워크 강의 https://example.com/lecture');
      f.append('files', new File(['UDP 소켓은 데이터 경계가 있다'], '공유한 메모.txt', { type: 'text/plain' }));
      const r = await fetch('/share-target', { method: 'POST', body: f });
      return { status: r.status, url: r.url };
    }""")
    report['share_post'] = status
    assert status['url'].endswith('/share'), status
    pg.evaluate("history.pushState({}, '', '/share'); dispatchEvent(new PopStateEvent('popstate'))")
    pg.wait_for_function("location.pathname === '/'", timeout=10000)
    pg.wait_for_selector('text=공유한 메모.txt', timeout=10000)
    pg.wait_for_selector('text=https://example.com/lecture', timeout=10000)
    report['shared_saved'] = True
    # 꺼낸 뒤에는 캐시에 남지 않는다
    report['share_cache_left'] = pg.evaluate("caches.open('dmi-share').then(c => c.keys()).then(k => k.length)")
    assert report['share_cache_left'] == 0
    # API는 캐시하지 않는다
    report['api_cached'] = pg.evaluate("caches.open('dmi-shell-v1').then(c => c.keys()).then(k => k.filter(r => new URL(r.url).pathname.startsWith('/api/')).length)")
    assert report['api_cached'] == 0
    # 4. 오프라인이어도 화면 껍데기는 뜬다
    ctx.set_offline(True)
    pg.goto(f'{base}/library')
    report['offline_shell'] = pg.evaluate("!!document.getElementById('root')") and pg.title().startswith('잡도리')
    ctx.set_offline(False)
    assert report['offline_shell']
    b.close()
print(json.dumps(report, ensure_ascii=False))
