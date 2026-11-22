"""Day 10 완료 기준: 360·768·1440px × ko·en 스크린샷 (가짜 API 빌드에서)"""
import sys
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'
import os; os.makedirs(out, exist_ok=True)
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for w, h in [(360, 800), (768, 1024), (1440, 900)]:
        for lang in ['ko', 'en']:
            ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR' if lang == 'ko' else 'en-US')
            pg = ctx.new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.goto(f'{base}/login')
            pg.wait_for_selector('form')
            pg.screenshot(path=f'{out}/login-{w}-{lang}.png')
            pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1')
            pg.click('button.primary')
            pg.wait_for_selector('.search input')
            pg.screenshot(path=f'{out}/home-{w}-{lang}.png')
            # 넘치는 곳 찾기: 가로 스크롤이 생기면 실패
            sw = pg.evaluate('document.documentElement.scrollWidth')
            if sw > w: errors.append(f'{w}px {lang}: 가로 넘침 {sw}px')
            ctx.close()
    b.close()
print('errors:', errors)
sys.exit(1 if errors else 0)
