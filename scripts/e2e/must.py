"""Day 35 완료 기준: Must 시나리오 E2E (가짜 API 빌드)
가입(초대) → 드롭 → AI 정리 → 검색 → 상세·편집 → 지식 우주 → 공유 → 게스트, 3크기 × ko·en.
NFR-01(드롭 → 처리 중 카드 1초)과 NFR-02 브라우저 쪽(20쪽 PDF 추출·업로드 시간)도 잰다."""
import sys, os, json, time
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:4173'
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots/must'
fx = 'packages/extractors/test/fixtures'
os.makedirs(out, exist_ok=True)
errors, report = [], {}

def go(pg, path):
    pg.evaluate("(p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }", path)

def nav(pg, href):
    pg.locator(f'a[href="{href}"]:visible').first.click()

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    for w, h in [(1440, 900), (768, 1024), (360, 800)]:
        for lang in ['ko', 'en']:
            tag = f'{w}-{lang}'
            ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR' if lang == 'ko' else 'en-US')
            pg = ctx.new_page()
            pg.on('pageerror', lambda e, t=tag: errors.append(f'{t}: {e}'))
            pg.on('console', lambda m, t=tag: m.type == 'error' and errors.append(f'{t}: {m.text}'))
            try:
                # 1. 초대 코드로 가입
                pg.goto(f'{base}/login?invite=HOSEO-7K2F'); pg.wait_for_selector('#invite')
                pg.fill('#displayName', '민아'); pg.fill('#email', f'mina-{tag}@hoseo.ac.kr'); pg.fill('#pw', 'password2')
                pg.click('form button.primary')
                pg.wait_for_url('**/welcome')
                nav(pg, '/')
                pg.wait_for_selector('[data-testid=file-input]', state='attached')
                # 2. 드롭 (파일 선택) → 처리 중 카드 (NFR-01)
                t0 = time.perf_counter()
                pg.set_input_files('[data-testid=file-input]', [f'{fx}/socket-lecture.pdf', f'{fx}/meeting.docx'])
                pg.wait_for_selector('.item-row[data-busy]', timeout=5000)
                report[f'nfr01-{tag}'] = round(time.perf_counter() - t0, 3)
                # 3. AI 정리 끝날 때까지 (가짜 처리 4초)
                pg.wait_for_function("() => [...document.querySelectorAll('.item-row[data-stage]')].every((e) => e.dataset.stage === 'done')", polling=500, timeout=20000)
                # 4. 검색 → 근거 발췌 → 상세
                pg.fill('.search input', 'UDP 소켓'); pg.keyboard.press('Enter')
                pg.wait_for_selector('.result .evidence mark', timeout=10000)
                pg.screenshot(path=f'{out}/search-{tag}.png')
                pg.click('.result h3')
                pg.wait_for_selector('#fTitle')
                item_path = pg.evaluate('location.pathname')
                # 5. 편집: 제목 바꾸고 저장 → 새 제목이 머리에 보인다
                pg.fill('#fTitle', '7주차 소켓 강의')
                pg.click('form:has(#fTitle) button.primary')
                pg.wait_for_selector('h1:has-text("7주차 소켓 강의")', timeout=5000)
                pg.screenshot(path=f'{out}/item-{tag}.png')
                # 6. 지식 우주
                nav(pg, '/universe')
                pg.wait_for_selector('.universe[data-renderer]:not([data-renderer=loading])', timeout=30000)
                pg.wait_for_selector('.u-legend, .u-controls', timeout=10000)
                pg.wait_for_timeout(1200)
                report[f'renderer-{tag}'] = pg.get_attribute('.universe', 'data-renderer')
                pg.screenshot(path=f'{out}/universe-{tag}.png')
                # 7. 공유 → 로그아웃 → 게스트로 열기
                go(pg, item_path)
                pg.wait_for_selector('#fTitle')
                pg.locator('.detail button', has_text='공유' if lang == 'ko' else 'Share').first.click()
                pg.click('.modal form button[type=submit]')
                link = pg.input_value('#share-link', timeout=5000)
                share_path = link[link.index('/s/'):]
                pg.keyboard.press('Escape')
                pg.evaluate('window.__dmiMock.logout()')
                go(pg, share_path)
                pg.wait_for_selector('.guest-detail h1:has-text("7주차 소켓 강의")', timeout=10000)
                pg.screenshot(path=f'{out}/guest-{tag}.png')
                # 넘침 검사
                sw = pg.evaluate('document.documentElement.scrollWidth')
                if sw > w: errors.append(f'{tag}: 가로 넘침 {sw}px')
                report[f'ok-{tag}'] = True
            except Exception as e:  # noqa: BLE001 - 어느 단계에서 멈췄는지 남긴다
                errors.append(f'{tag}: {type(e).__name__}: {str(e).splitlines()[0]}')
                pg.screenshot(path=f'{out}/FAIL-{tag}.png')
            ctx.close()
    # NFR-02 (브라우저 쪽): 20쪽 PDF를 드롭해 추출·조각·업로드가 끝나 서버 처리로 넘어가기까지
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, locale='ko-KR')
    pg = ctx.new_page()
    pg.goto(f'{base}/login'); pg.wait_for_selector('form')
    pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1'); pg.click('form button.primary')
    pg.wait_for_selector('[data-testid=file-input]', state='attached')
    t0 = time.perf_counter()
    pg.set_input_files('[data-testid=file-input]', [f'{fx}/lecture-20p.pdf'])
    pg.wait_for_function("() => { const e = document.querySelector('.item-row[data-stage]'); return e && !['waiting', 'read', 'ocr'].includes(e.dataset.stage); }", polling=100, timeout=60000)
    report['nfr02-browser-20p'] = round(time.perf_counter() - t0, 2)
    chunks = pg.evaluate("window.__dmiMock._items.find((i) => i.fileName === 'lecture-20p.pdf').chunks.length")
    pages = pg.evaluate("new Set(window.__dmiMock._items.find((i) => i.fileName === 'lecture-20p.pdf').chunks.map((c) => c.locator.page)).size")
    report['nfr02-chunks'] = chunks
    report['nfr02-pages'] = pages
    ctx.close()
    b.close()
print(json.dumps(report, ensure_ascii=False))
print('errors:', errors)
sys.exit(1 if errors else 0)
