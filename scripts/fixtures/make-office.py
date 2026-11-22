"""Day 39 추가 형식 샘플 (직접 쓴 짧은 예시): PPTX(제목·글머리·표·발표자 노트), XLSX(시트 2개·날짜·숨긴 시트·60행), CSV(EUC-KR·따옴표)"""
import os, sys, datetime
from pptx import Presentation
from pptx.util import Inches
import openpyxl

out = sys.argv[1] if len(sys.argv) > 1 else 'packages/extractors/test/fixtures'
os.makedirs(out, exist_ok=True)

p = Presentation()
p.core_properties.title = '소프트웨어공학 중간 발표'
s1 = p.slides.add_slide(p.slide_layouts[0])
s1.shapes.title.text = '스터디 그룹 매칭 시스템'
s1.placeholders[1].text = 'INFP + 오이 팀'
s2 = p.slides.add_slide(p.slide_layouts[1])
s2.shapes.title.text = '요구사항'
tf = s2.placeholders[1].text_frame
tf.text = '시간표가 겹치는 학생끼리 묶는다'
para = tf.add_paragraph(); para.text = '같은 과목을 듣는 학생을 우선한다'; para.level = 1
s2.notes_slide.notes_text_frame.text = '여기서 매칭 점수 공식을 설명한다'
s3 = p.slides.add_slide(p.slide_layouts[5])
s3.shapes.title.text = '일정'
tbl = s3.shapes.add_table(3, 2, Inches(1), Inches(2), Inches(6), Inches(1.5)).table
for r, (a, b) in enumerate([('주차', '할 일'), ('8주차', '설계 문서'), ('12주차', '시연')]):
    tbl.cell(r, 0).text = a; tbl.cell(r, 1).text = b
p.save(f'{out}/presentation.pptx')

wb = openpyxl.Workbook()
ws = wb.active; ws.title = '지출'
ws.append(['날짜', '항목', '금액'])
for i in range(60):
    ws.append([datetime.date(2026, 9, 1) + datetime.timedelta(days=i), f'식비 {i + 1}', 5000 + i * 100])
for row in ws.iter_rows(min_row=2, max_col=1):
    for c in row: c.number_format = 'yyyy-mm-dd'
ws2 = wb.create_sheet('메모')
ws2.append(['구분', '내용'])
ws2.append(['예산', '한 달 식비 30만원'])
ws3 = wb.create_sheet('숨김'); ws3.append(['비밀', '보이면 안 됨']); ws3.sheet_state = 'hidden'
wb.save(f'{out}/budget.xlsx')

csv = '이름,학과,메모\n도윤,컴퓨터공학,"쉼표, 포함"\n민아,경영,"줄바꿈\n포함"\n준,"따옴표 ""인용""",끝\n'
open(f'{out}/members-euckr.csv', 'wb').write(csv.encode('euc-kr'))
print('ok')
