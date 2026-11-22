"""추출기 테스트용 샘플 문서를 만든다 (Day 14). 내용은 직접 쓴 짧은 예시 글이다."""
import os, sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
import docx

out = sys.argv[1] if len(sys.argv) > 1 else 'packages/extractors/test/fixtures'
os.makedirs(out, exist_ok=True)

# 한국어 PDF는 Chromium으로 그린다 (Noto CJK 글꼴을 심고 ToUnicode가 붙어 글자를 뽑을 수 있다)
from playwright.sync_api import sync_playwright
html = """<html lang=ko><head><meta charset=utf-8><title>네트워크 프로그래밍 7주차</title>
<style>body{font-family:'Noto Sans CJK KR',sans-serif;margin:40px}h1{font-size:28px}p{font-size:14px}.pb{page-break-after:always}
table{border-collapse:collapse}td,th{border:1px solid #333;padding:4px 10px}</style></head><body>
<section class=pb><h1>UDP 소켓 프로그래밍</h1><p>UDP는 데이터의 경계가 존재하므로 sendto를 세 번 호출하면 recvfrom도 세 번 호출해야 한다.</p><p>TCP는 스트림이라 경계가 없다.</p></section>
<section class=pb><h1>pipe와 프로세스 통신</h1><p>pipe 함수는 파일 디스크립터 두 개를 만든다. 하나는 읽기, 하나는 쓰기에 쓴다.</p></section>
<section><h1>정리 표</h1><table><tr><th>구분</th><th>TCP</th><th>UDP</th></tr><tr><td>연결</td><td>있음</td><td>없음</td></tr><tr><td>경계</td><td>없음</td><td>있음</td></tr></table></section>
</body></html>"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(); pg.set_content(html)
    pg.pdf(path=f'{out}/socket-lecture.pdf', format='A4', display_header_footer=False)
    b.close()

d = docx.Document()
d.add_heading('소프트웨어공학 회의록', 0)
d.add_heading('결정한 것', level=1)
d.add_paragraph('요구사항 명세서는 금요일까지 제출한다.')
d.add_paragraph('스터디 매칭 알고리즘은 시간표 겹침을 우선으로 한다.', style='List Bullet')
t = d.add_table(rows=3, cols=2)
for r, (a, b) in enumerate([('담당', '할 일'), ('도윤', '화면 설계'), ('설빈', 'DB 설계')]):
    t.cell(r, 0).text = a; t.cell(r, 1).text = b
d.add_heading('다음 회의', level=1)
d.add_paragraph('다음 주 화요일 오후 3시.')
d.save(f'{out}/meeting.docx')

c = canvas.Canvas(f'{out}/scanned.pdf', pagesize=A4)  # 글자 없는 쪽: 그림만
c.rect(100, 400, 300, 200, fill=1); c.showPage(); c.save()
print('ok')

# OCR용 한국어 스크린샷 (Day 16)
html2 = """<html lang=ko><body style="margin:0;background:#fff;font-family:'Noto Sans CJK KR';padding:24px;width:760px">
<div style="font-size:22px;font-weight:700">카카오톡 공지</div>
<p style="font-size:18px">기말고사는 12월 15일 오후 2시에 본관 301호에서 봅니다.</p>
<p style="font-size:18px">범위는 소켓 프로그래밍과 멀티스레드입니다. Network Programming</p></body></html>"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 800, 'height': 220}); pg.set_content(html2)
    pg.screenshot(path=f'{out}/notice-screenshot.png'); b.close()

# 스캔본 PDF: 글자 레이어 없이 그림만 (Day 16 OCR)
c = canvas.Canvas(f'{out}/scanned-notice.pdf', pagesize=A4)
c.drawImage(f'{out}/notice-screenshot.png', 40, 500, width=520, height=143); c.showPage(); c.save()
