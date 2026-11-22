"""Day 31 완료 기준: 지식 우주 화면 (가짜 API 빌드). 3크기 스크린샷, 별 클릭 → 패널 → 원문 보기, 5,000개 프레임 속도"""
import sys, os, json
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'
n_big = int(sys.argv[3]) if len(sys.argv) > 3 else 5000
os.makedirs(out, exist_ok=True)
errors, report = [], {}

def login(pg):
    pg.goto(f'{base}/login'); pg.wait_for_selector('form')
    pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('button.primary')
    pg.wait_for_selector('.search input')

def open_universe(pg, n):
    pg.evaluate(f'window.__dmiMock.seedUniverse({n})')
    pg.locator('a[href="/universe"]:visible').first.click()  # 새로고침하면 가짜 API 상태가 사라진다
    pg.wait_for_function('!!(window.__dmiScene && document.querySelector(".u-legend"))', polling=500, timeout=60000)
    pg.wait_for_timeout(1500)

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for w, h in [(1440, 900), (768, 1024), (360, 800)]:
        ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR', has_touch=(w == 360), is_mobile=(w == 360))
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
        login(pg)
        open_universe(pg, 150)
        kind = pg.evaluate('window.__dmiScene.kind')
        pg.screenshot(path=f'{out}/universe-{w}.png')
        # 화면 안의 별 하나를 눌러 패널 열기
        pos = pg.evaluate('''() => { const s = window.__dmiScene; const host = document.querySelector('.u-canvas').getBoundingClientRect();
          for (const el of window.__dmiMock._items) { const p = s.screenOf(el.id); if (p && p.x > 200 && p.x < host.width - 380 && p.y > 140 && p.y < host.height - 120) return { x: p.x + host.left, y: p.y + host.top, id: el.id }; } return null; }''')
        if w == 1440:
            pg.click('button:has-text("자동 회전")')
            pg.wait_for_timeout(600)
            pos = pg.evaluate('''() => { const s = window.__dmiScene; const host = document.querySelector('.u-canvas').getBoundingClientRect();
              for (const el of window.__dmiMock._items) { const p = s.screenOf(el.id); if (p && p.x > 200 && p.x < host.width - 380 && p.y > 140 && p.y < host.height - 120) return { x: p.x + host.left, y: p.y + host.top, id: el.id }; } return null; }''')
            pg.mouse.move(pos['x'], pos['y']); pg.wait_for_timeout(300)
            if not pg.is_visible('.u-tip'): errors.append('툴팁이 안 보임')
            pg.mouse.click(pos['x'], pos['y'])
            pg.wait_for_selector('.u-panel', timeout=5000)
            pg.wait_for_timeout(1200)
            pg.screenshot(path=f'{out}/universe-{w}-panel.png')
            # 별로 들어가기: 패널의 "조각 보기" → 행성이 뜨고 경로가 세 단계
            pg.click('.u-panel button:has-text("조각 보기")')
            pg.wait_for_selector('.u-planets a', timeout=5000)
            pg.wait_for_timeout(1300)
            pg.screenshot(path=f'{out}/universe-{w}-planets.png')
            report['crumbDepth'] = pg.evaluate('document.querySelectorAll(".u-crumb button").length + 1')
            pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
            pg.click('.u-panel button:has-text("자세히 보기")')
            pg.wait_for_url('**/items/**', timeout=5000)
            report['panelOpensItem'] = True
        sw = pg.evaluate('document.documentElement.scrollWidth')
        if sw > w: errors.append(f'{w}px: 가로 넘침 {sw}px')
        report[f'kind-{w}'] = kind
        ctx.close()
    # WebGL을 끈 브라우저: 2D 캔버스로 그리고, 별을 누르면 패널, 두 번 누르면 성단으로
    b2 = p.chromium.launch(args=['--disable-3d-apis'])
    ctx = b2.new_context(viewport={'width': 1280, 'height': 800}, locale='ko-KR')
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    login(pg)
    open_universe(pg, 150)
    report['kind-nowebgl'] = pg.evaluate('document.querySelector(".universe").dataset.renderer')
    pos = pg.evaluate('''() => { const s = window.__dmiScene; const host = document.querySelector('.u-canvas').getBoundingClientRect();
      for (const el of window.__dmiMock._items) { const p = s.screenOf(el.id); if (p && p.x > 200 && p.x < host.width - 380 && p.y > 140 && p.y < host.height - 120) return { x: p.x + host.left, y: p.y + host.top }; } return null; }''')
    pg.mouse.dblclick(pos['x'], pos['y']); pg.wait_for_timeout(900)
    report['2dEnteredCluster'] = pg.evaluate('!!document.querySelector(".u-crumb [aria-current]")')
    pg.screenshot(path=f'{out}/universe-2d.png')
    ctx.close(); b2.close()
    # 5,000개 프레임 속도 (소프트웨어 렌더러라 실제 GPU보다 느리다: 노트북에서 다시 잼)
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR')
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    login(pg)
    open_universe(pg, 200)
    # 들어오자마자 도는 자동 재배치가 끝난 뒤에 잰다 (안 그러면 새 데이터가 덮어쓴다)
    pg.wait_for_selector('.u-controls button:has-text("다시 배치"):not([disabled])', timeout=60000)
    pg.wait_for_timeout(1000)
    # 서버(와 가짜 API)는 한 번에 별 3,000개까지 보내므로, 장면 성능은 합성 데이터 n개를 바로 넣어 잰다
    pg.evaluate('''(n) => { const s = window.__dmiScene; let x = 7; const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
      const cl = Array.from({ length: 16 }, (_, k) => ({ id: 'c' + k, name: '성단 ' + k, color: `hsl(${k * 22}, 60%, 60%)`, center: [r() * 160 - 80, r() * 160 - 80, r() * 160 - 80], center2: [r() * 160 - 80, r() * 160 - 80], radius: 14, count: n / 16 }));
      const stars = Array.from({ length: n }, (_, i) => { const c = cl[i % 16]; const p = c.center.map((v) => v + (r() - 0.5) * 28);
        return { id: 's' + i, title: '별 ' + i, clusterId: c.id, color: c.color, pos: p, pos2: [p[0], p[2]], size: 0.6 + r() * 1.6, brightness: r() < 0.1 ? 1 : 0.45 }; });
      const links = []; for (let i = 0; i < n; i++) for (let k = 1; k <= 2; k++) links.push({ a: 's' + i, b: 's' + ((i + 16 * k) % n), score: 0.8 });
      s.setData({ stars, clusters: cl, links }); }''', n_big)
    pg.wait_for_timeout(5000)
    report['stars'] = n_big
    report['fps5000'] = pg.evaluate('window.__dmiScene.fps()')
    pg.screenshot(path=f'{out}/universe-{n_big}.png')
    ctx.close()
    b.close()
print(json.dumps(report, ensure_ascii=False))
print('errors:', errors)
sys.exit(1 if errors else 0)
