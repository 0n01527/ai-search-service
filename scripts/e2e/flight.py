"""Day 56 완료 기준: 1인칭 비행. 버튼 → 조준점·도움말, W로 앞으로 가면 카메라가 움직이고, 화면 가운데 별을 누르면 상세 패널,
Esc로 나가면 궤도 보기로 돌아온다. 휴대폰 크기에서는 버튼이 없다. 2,000개에서 비행 중 프레임 속도.
쓰는 법: python3 scripts/e2e/flight.py http://127.0.0.1:4173 (VITE_API=mock 빌드)
(헤드리스는 포인터 잠금이 안 될 수 있어 끌어서 둘러보기 경로로도 확인한다. FPS는 SwiftShader라 노트북 GPU에서 다시)"""
import sys, json
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
report, errors = {}, []

def login(pg):
    pg.goto(f'{base}/login'); pg.wait_for_selector('form')
    pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('button.primary')
    pg.wait_for_selector('.search input')

def open_universe(pg, n):
    pg.evaluate(f'window.__dmiMock.seedUniverse({n})')
    pg.locator('a[href="/universe"]:visible').first.click()
    pg.wait_for_function('!!(window.__dmiScene && document.querySelector(".u-legend"))', polling=500, timeout=60000)
    pg.wait_for_timeout(1200)

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    # 휴대폰: 비행 버튼 없음
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='ko-KR', has_touch=True, is_mobile=True)
    pg = ctx.new_page(); login(pg); open_universe(pg, 40)
    report['mobile_button'] = pg.locator('button:has-text("비행")').count()
    assert report['mobile_button'] == 0
    ctx.close()

    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR')
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append(str(e)))
    login(pg); open_universe(pg, 2000)
    pg.click('button:has-text("자동 회전")')  # 끄기
    pg.click('button:has-text("비행")')
    pg.wait_for_selector('.u-flight .u-cross')
    report['help'] = pg.inner_text('.u-flight-help')
    cam = lambda: pg.evaluate('window.__dmiScene.screenOf ? (() => { const s = window.__dmiMock._items.slice(0, 40).map((i) => window.__dmiScene.screenOf(i.id)); return JSON.stringify(s); })() : ""')
    before = cam()
    pg.keyboard.down('KeyW'); pg.wait_for_timeout(900); pg.keyboard.up('KeyW')
    report['moved'] = cam() != before
    assert report['moved']
    # 속도 단계
    pg.mouse.move(720, 450); pg.mouse.wheel(0, -200); pg.wait_for_timeout(200)
    report['speed_text'] = pg.inner_text('.u-flight-help').split('·')[-1].strip()
    # 비행 중 프레임 속도 (계속 앞으로)
    pg.keyboard.down('KeyW'); pg.wait_for_timeout(2500)
    report['fps_flying_2000'] = pg.evaluate('window.__dmiScene.fps()')
    pg.keyboard.up('KeyW')
    # 화면 안의 별 하나를 골라 누르면 패널 (잠금이 안 되면 그 자리를 누른다)
    pos = pg.evaluate('''() => { const s = window.__dmiScene; const host = document.querySelector('.u-canvas').getBoundingClientRect();
      for (const el of window.__dmiMock._items) { const q = s.screenOf(el.id); if (q && q.x > 300 && q.x < host.width - 420 && q.y > 160 && q.y < host.height - 200) return { x: q.x + host.left, y: q.y + host.top }; } return null; }''')
    report['locked'] = pg.evaluate("!!document.pointerLockElement")
    if report['locked']:
        # 잠금 중에는 조준점(가운데)의 별을 고른다: 마우스를 움직여 가장 가까운 별을 가운데로 (몇 번 다듬기)
        for _ in range(8):
            off = pg.evaluate('''() => { const s = window.__dmiScene; const host = document.querySelector('.u-canvas').getBoundingClientRect();
              const c = document.querySelector('.u-canvas canvas').getBoundingClientRect();
              let best = null; for (const el of window.__dmiMock._items) { const q = s.screenOf(el.id); if (!q) continue; const d = Math.hypot(q.x - c.width / 2, q.y - c.height / 2); if (!best || d < best.d) best = { d, dx: q.x - c.width / 2, dy: q.y - c.height / 2 }; } return best; }''')
            report.setdefault('aim', []).append(round(off['d']))
            if off['d'] < 4: break
            # 잠금 중엔 움직인 양(movementX)만 쓰인다: 화면 거리 ÷ 초점 거리 ÷ 감도 ≈ 0.47배
            # (헤드리스 Chromium은 잠금 중 movementX를 0으로 보내므로 같은 모양의 이벤트를 직접 보낸다)
            pg.evaluate(f"document.dispatchEvent(new MouseEvent('mousemove', {{ movementX: {off['dx'] * 0.47}, movementY: {off['dy'] * 0.47} }}))"); pg.wait_for_timeout(1500)  # SwiftShader는 프레임이 느려 다음 그림을 기다린다
        pg.wait_for_timeout(1500); pg.mouse.down(); pg.mouse.up()
        pg.wait_for_selector('.u-panel', timeout=5000)
        report['panel'] = True
    elif pos:
        pg.mouse.click(pos['x'], pos['y'])
        pg.wait_for_selector('.u-panel', timeout=5000)
        report['panel'] = True
    # Esc로 나가기
    report['panel_before_esc'] = pg.locator('.u-panel').count()
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    report['exited'] = pg.locator('.u-flight').count() == 0
    report['panel_kept'] = pg.locator('.u-panel').count() == 1
    assert report['exited'] and report['panel_kept']
    pg.screenshot(path='/tmp/flight-after.png')
    b.close()
report['errors'] = errors[:5]
print(json.dumps(report, ensure_ascii=False))
sys.exit(1 if errors else 0)
