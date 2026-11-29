"""Day 43 완료 기준: 우주 검색하면 1위 항목으로 카메라가 간다, 2D 지도·타임라인 (가짜 API 빌드)"""
import sys, os, json
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'
os.makedirs(out, exist_ok=True)
errors, report = [], {}
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.goto(f'{base}/login'); pg.wait_for_selector('form')
    pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('form button.primary')
    pg.wait_for_selector('.search input')
    pg.evaluate('window.__dmiMock.seedUniverse(200)')
    pg.locator('a[href="/universe"]:visible').first.click()
    pg.wait_for_function('!!(window.__dmiScene && document.querySelector(".u-legend"))', polling=500, timeout=60000)
    pg.wait_for_selector('.u-controls button:has-text("다시 배치"):not([disabled])', timeout=60000)
    pg.click('button:has-text("자동 회전")')
    pg.fill('#u-q', '영수증'); pg.keyboard.press('Enter')
    pg.wait_for_selector('.u-found', timeout=10000)
    pg.wait_for_selector('.u-panel', timeout=10000)
    pg.wait_for_timeout(1400)
    sel = pg.get_attribute('.u-panel', 'data-star')
    pos = pg.evaluate('(id) => window.__dmiScene.screenOf(id)', sel)
    host = pg.evaluate('(() => { const r = document.querySelector(".u-canvas").getBoundingClientRect(); return { w: r.width, h: r.height }; })()')
    dist = ((pos['x'] - host['w'] / 2) ** 2 + (pos['y'] - host['h'] / 2) ** 2) ** 0.5 if pos else 9999
    report['top1DistanceFromCenterPx'] = round(dist)
    if dist > 80: errors.append(f'1위 별이 화면 가운데에서 {dist:.0f}px 떨어짐')
    pg.screenshot(path=f'{out}/universe-search.png')
    pg.keyboard.press('Escape'); pg.keyboard.press('Escape')
    pg.click('button:has-text("2D 지도")'); pg.wait_for_timeout(1300)
    pg.screenshot(path=f'{out}/universe-flat.png')
    pg.fill('#u-time', '40'); pg.wait_for_timeout(500)
    pg.screenshot(path=f'{out}/universe-timeline.png')
    b.close()
print(json.dumps(report, ensure_ascii=False)); print('errors:', errors)
sys.exit(1 if errors else 0)
