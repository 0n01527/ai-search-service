"""전체 E2E — 내 PC판 서버(Node + SQLite, Docker 안과 같은 코드), AI는 가짜(규칙 LLM, 해시 임베딩).
핵심 시나리오 × 화면 3크기 × 언어 2개:
  1 로그인 → 2 드롭(PDF·DOCX)과 정리 → 3 검색·근거·상세 편집 → 4 질문에 답(근거 표시)
  → 5 취업 준비: 공고·경험 넣기 → 갭 분석(원문 근거·내 판정) → 면접 질문 → 지원 현황 → 역량 지도
  → 6 지식 우주 → 7 전체 내보내기 zip
쓰는 법: bash scripts/e2e/stack.sh   (서버 빌드 → 빈 데이터 폴더 → 내 PC판 서버 → 이 스크립트)
       또는 서버가 떠 있으면 python3 scripts/e2e/full.py http://localhost:8787 [스크린샷 폴더]
"""
import io, json, os, sys, time, zipfile
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787'  # localhost여야 Secure 쿠키(__Host-)가 http에서도 붙는다
out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots/full'
only = os.environ.get('E2E_ONLY')  # 예: 1440-ko
fx = 'packages/extractors/test/fixtures'
career = 'scripts/demo/data/career'
os.makedirs(out, exist_ok=True)
errors, report = [], {}
H = {'x-dmi-csrf': '1'}
run_id = str(int(time.time()))[-6:]

def go(pg, path):
    pg.evaluate("(p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }", path)

def nav(pg, href):
    pg.locator(f'a[href="{href}"]:visible').first.click()

def tick(req):
    """작업 한 번 돌리기. 내 PC판(Node)은 서버 안 작업 루프가 1초마다 돌므로 기다리기만 한다"""
    if os.environ.get('E2E_RUNTIME') == 'node':
        time.sleep(1.2)
        return
    r = req.post(f"{base.replace('localhost', '127.0.0.1')}/cdn-cgi/local/explorer/api/local/scheduled?worker=dropmyinfo-local", data={'cron': '*/2 * * * *'})
    assert r.ok and r.json().get('success'), f'로컬 Cron 실패: {r.status} {r.text()[:200]}'

def wait_ready(pg, n, timeout=90):
    """올린 n개가 모두 정리될 때까지 Cron을 돌리며 기다린다"""
    t0 = time.time()
    while time.time() - t0 < timeout:
        tick(pg.request)
        items = pg.request.get(f'{base}/api/items?limit=50').json()['items']
        if len(items) >= n and all(i['status'] == 'ready' for i in items):
            return round(time.time() - t0, 1), items
        pg.wait_for_timeout(1500)
    raise TimeoutError(f'정리 대기 초과: {[(i["fileName"], i["status"]) for i in items]}')

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    owner = b.new_context()
    r = owner.request.post(f'{base}/api/auth/login', headers=H, data={'email': 'doyun@hoseo.ac.kr', 'password': 'password1'})
    assert r.ok, f'소유자 로그인 실패 {r.status}'
    for w, h in [(1440, 900), (768, 1024), (360, 800)]:
        for lang in ['ko', 'en']:
            tag = f'{w}-{lang}'
            if only and only != tag: continue
            ko = lang == 'ko'
            ctx = b.new_context(viewport={'width': w, 'height': h}, locale='ko-KR' if ko else 'en-US', accept_downloads=True, has_touch=w < 500, is_mobile=w < 500)
            pg = ctx.new_page()
            pg.on('pageerror', lambda e, t=tag: errors.append(f'{t}: {e}'))
            pg.on('console', lambda m, t=tag: m.type == 'error' and 'Failed to load resource' not in m.text and errors.append(f'{t}: {m.text}'))
            # 보안 헤더(CSP)가 우리 화면의 무엇이든 막으면 실패로 (Day 58)
            pg.on('console', lambda m, t=tag: ('Content Security Policy' in m.text or 'Refused to' in m.text) and errors.append(f'{t}: CSP {m.text[:160]}'))
            step = 'start'
            try:
                # 1. 로그인 (계정 하나, 가입 없음)
                step = 'login'
                pg.goto(f'{base}/login'); pg.wait_for_selector('#email')
                pg.fill('#email', 'doyun@hoseo.ac.kr'); pg.fill('#pw', 'password1')
                pg.click('form button.primary')
                pg.wait_for_url(lambda u: '/login' not in u)
                # 계정 언어가 화면 언어를 정한다: 이 조합의 언어로
                assert pg.request.patch(f'{base}/api/me', headers=H, data={'locale': lang}).ok
                pg.reload()
                nav(pg, '/')
                pg.wait_for_selector('[data-testid=file-input]', state='attached')
                # 2. 드롭 → 처리 중 카드(NFR-01) → Cron으로 AI 정리
                step = 'drop'
                t0 = time.perf_counter()
                pg.set_input_files('[data-testid=file-input]', [f'{fx}/socket-lecture.pdf', f'{fx}/meeting.docx'])
                pg.wait_for_selector('.item-row[data-busy]', timeout=5000)
                report[f'nfr01-{tag}'] = round(time.perf_counter() - t0, 3)
                pg.wait_for_function("() => [...document.querySelectorAll('.item-row[data-stage]')].every((e) => ['done', 'queued', 'processing'].includes(e.dataset.stage) || e.dataset.stage === 'done')", polling=500, timeout=30000)
                secs, items = wait_ready(pg, 2)
                report[f'ready-{tag}'] = secs
                # 3. 검색 → 근거 → 상세·편집
                step = 'search'
                pg.fill('.search input', 'UDP 소켓'); pg.keyboard.press('Enter')
                pg.wait_for_selector('.result .evidence mark', timeout=15000)
                pg.screenshot(path=f'{out}/search-{tag}.png')
                pg.click('.result h3')
                pg.wait_for_selector('#fTitle')
                item_path = pg.evaluate('location.pathname')
                # 원본 미리보기(PDF 뷰어: pdf.js 워커)가 CSP 아래에서 그려지는지
                if w == 1440:
                    pg.wait_for_selector('.pdf-viewer canvas, .viewer canvas, canvas', timeout=15000)
                    report[f'csp-{tag}'] = pg.request.get(base + '/').headers.get('content-security-policy', '')[:40]
                    # OCR(tesseract wasm 워커)도 CSP 아래에서 돈다: 캡처를 넣고 글자가 검색되는지
                    go(pg, '/')
                    pg.wait_for_selector('[data-testid=file-input]', state='attached')
                    pg.set_input_files('[data-testid=file-input]', [f'{fx}/notice-screenshot.png'])
                    secs, _ = wait_ready(pg, 3, timeout=180)
                    report[f'ocr-ready-{tag}'] = secs
                    hits = pg.request.get(f'{base}/api/search?q=' + '기말고사').json()['results']
                    report[f'ocr-search-{tag}'] = [h['item']['fileName'] for h in hits]
                    assert any(h['item']['fileName'] == 'notice-screenshot.png' for h in hits), '캡처 글자가 검색되지 않는다 (OCR이 CSP에 막혔나)'
                    go(pg, item_path)
                    pg.wait_for_selector('#fTitle')
                pg.fill('#fTitle', '7주차 소켓 강의')
                pg.click('form:has(#fTitle) button.primary')
                pg.wait_for_selector('h1:has-text("7주차 소켓 강의")', timeout=5000)
                # 4. 질문에 답 (가짜 모델), 근거 번호
                step = 'answer'
                go(pg, '/search?q=' + ('UDP 소켓은 경계가 있나요?' if ko else 'Does a UDP socket keep message boundaries?'))
                # AI는 물을 때만 (P6): "찾은 자료로 요약해줘"
                pg.wait_for_selector('.result', timeout=15000)
                pg.get_by_role('button', name='찾은 자료로 요약해줘' if ko else 'Summarize these results').click()
                pg.wait_for_selector('.answer', timeout=15000)
                pg.wait_for_function("() => { const a = document.querySelector('.answer'); return a && a.getAttribute('aria-busy') === 'false' && a.innerText.length > 20; }", polling=500, timeout=30000)
                report[f'answer-{tag}'] = pg.inner_text('.answer')[:60].replace('\n', ' ')
                assert pg.locator('.answer .cite, .answer .src').count() > 0, '답에 근거 번호가 없다'
                pg.screenshot(path=f'{out}/answer-{tag}.png')
                # 5. 취업 준비 (설계서 6장): 넣는 화면이 용도를 정한다
                step = 'career'
                nav(pg, '/postings')
                pg.wait_for_selector('[data-testid=posting-file]', state='attached')
                pg.set_input_files('[data-testid=posting-file]', [f'{career}/공고-호서테크-백엔드.txt'])
                pg.wait_for_selector('.posting-row', timeout=30000)
                nav(pg, '/experiences')
                pg.wait_for_selector('[data-testid=experience-file]', state='attached')
                pg.set_input_files('[data-testid=experience-file]', [f'{career}/경험-DB-팀프로젝트.md'])
                pg.wait_for_selector('.exp-card', timeout=30000)
                t0 = time.time()
                while time.time() - t0 < 30:
                    xs = pg.request.get(f'{base}/api/career/experiences').json()['experiences']
                    if xs and xs[0]['star']['r']: break
                    pg.wait_for_timeout(1000)
                report[f'career-exp-{tag}'] = xs[0]['title']
                nav(pg, '/postings')
                pg.locator('.posting-row').first.click()
                pg.wait_for_selector('.gap-row', timeout=15000)
                rows = pg.locator('.gap-row')
                report[f'career-gap-{tag}'] = {'rows': rows.count(), 'met': pg.locator('.gap-row.v-met').count()}
                assert pg.locator('.gap-row.v-met').count() >= 2, '경험이 있는데 충족 판정이 없다'
                assert pg.locator('.quote mark').count() == rows.count(), '요구 항목마다 원문 근거가 있어야 한다'
                # 우대 항목 하나를 내가 "부분"으로
                pref = pg.locator('.gap-row:has(.kind-pref)').first
                pref.locator('select').first.select_option('partial')
                pref.locator('.by-me').wait_for(timeout=10000)
                pg.screenshot(path=f'{out}/gap-{tag}.png', full_page=True)
                pg.locator('.posting-actions a.primary').click()
                pg.wait_for_selector('.question textarea', timeout=15000)
                pg.locator('.question textarea').first.fill('저는 MySQL 스키마를 설계했고 조회 시간을 3초에서 0.4초로 줄였습니다.' if ko else 'I designed the MySQL schema and cut query time from 3s to 0.4s.')
                pg.locator('.question button.btn').first.click()
                pg.wait_for_selector('.feedback li', timeout=10000)
                # 질문 다시 만들기: 답을 쓴 질문은 답과 함께 남는다
                n_before = pg.locator('.question').count()
                pg.get_by_role('button', name='질문 다시 만들기' if ko else 'Make new questions').click()
                pg.wait_for_selector('.toast.on', timeout=10000)
                assert '0.4' in pg.locator('.question textarea').first.input_value(), '다시 만들었더니 쓴 답이 사라졌다'
                assert pg.locator('.question').count() >= n_before - 1, '다시 만든 질문 수가 너무 적다'
                report[f'refresh-{tag}'] = pg.locator('.question').count()
                # 면접 준비에 CS 기본기 질문이 들어 있다
                assert pg.locator('.kind-cs').count() >= 1, 'CS 기본기 질문이 없다'
                # 기술 준비: CS 답 점검, 코딩 테스트 기록 (GitHub은 바깥 인터넷이 필요해 시연판·단위 테스트에서 본다)
                nav(pg, '/prep')
                pg.wait_for_selector('.cs-list', timeout=15000)
                pg.locator('.cs-q').first.click()
                pg.locator('.cs-body textarea').fill('프로세스는 메모리를 따로 쓰고 스레드는 힙을 공유합니다. 제가 채팅 서버 과제에서 스레드로 접속을 나눠 문맥 전환 비용을 줄였습니다.')
                pg.locator('.cs-body .btn').click()
                pg.wait_for_selector('.cs-body .feedback li', timeout=5000)
                pg.locator('.seg-tabs [role=tab]').nth(1).click()
                pg.wait_for_selector('.coding-form', timeout=10000)
                pg.fill('#co-title', 'BOJ 1260')
                pg.locator('.coding-form button.primary').click()
                pg.wait_for_selector('.coding-logs li', timeout=5000)
                assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), '기술 준비 화면이 옆으로 넘친다'
                nav(pg, '/board')
                pg.wait_for_selector('.board-card', timeout=15000)
                pg.locator('.board-card button').nth(1).click()
                pg.wait_for_function("() => document.querySelectorAll('.column')[1].querySelector('.board-card')", timeout=10000)
                nav(pg, '/map')
                pg.wait_for_selector('.radar', timeout=15000)
                pg.select_option('#map-posting', index=1)
                pg.wait_for_selector('.comp.req-must', timeout=15000)
                pg.locator('.comp.have').first.click()
                pg.wait_for_selector('.map-panel a', timeout=10000)
                pg.screenshot(path=f'{out}/map-{tag}.png', full_page=True)
                # 5b. 추천: 공고 맞춤 추천(비슷한 공고·메울 자료)과 홈의 오늘 할 일
                nav(pg, '/')
                step = 'today'
                # 추천이 없을 수도 있다 (급한 일 없음): 칸과 안내만 확인
                pg.wait_for_selector('.today .today-item, .today p.muted:not(:has-text("…"))', timeout=15000)
                report[f'today-{tag}'] = pg.locator('.today-item h3').all_inner_texts() or pg.locator('.today p.muted').all_inner_texts()
                # 6. 도토리 창고 (지식 우주 대신)
                step = 'storage'
                nav(pg, '/storage')
                pg.wait_for_selector('.st-level', timeout=15000)
                report[f'storage-{tag}'] = pg.locator('.st-level').inner_text()
                pg.screenshot(path=f'{out}/storage-{tag}.png')
                # 7. 전체 내보내기: zip 안에 올린 두 개 + manifest
                step = 'export'
                go(pg, '/settings')
                with pg.expect_download(timeout=30000) as dl:
                    pg.locator('.export button.primary').first.click()
                data = open(dl.value.path(), 'rb').read()
                names = zipfile.ZipFile(io.BytesIO(data)).namelist()
                report[f'export-{tag}'] = sorted(n.split('/')[-1] for n in names)
                assert 'manifest.json' in names and any(n.endswith('socket-lecture.pdf') for n in names) and any(n.endswith('meeting.docx') for n in names), names
                sw = pg.evaluate('document.documentElement.scrollWidth')
                if sw > w: errors.append(f'{tag}: 가로 넘침 {sw}px')
                report[f'ok-{tag}'] = True
            except Exception as e:  # noqa: BLE001 - 어느 단계에서 멈췄는지 남긴다
                errors.append(f'{tag} [{step}]: {type(e).__name__}: {str(e).splitlines()[0][:200]}')
                pg.screenshot(path=f'{out}/FAIL-{tag}.png')
            ctx.close()
    b.close()
print(json.dumps(report, ensure_ascii=False))
print('errors:', errors)
sys.exit(1 if errors else 0)
