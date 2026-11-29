import { markdownToHwpx } from '@ssabrojs/hwpxjs';
import { writeFileSync } from 'node:fs';
const md = `# 운영체제 과제 안내

## 제출 방법

과제는 **11월 28일**까지 LMS에 PDF로 올린다.

## 평가 기준

| 항목 | 배점 |
| --- | --- |
| 스케줄러 구현 | 50 |
| 보고서 | 30 |

교착 상태 회피 알고리즘을 설명하라.
`;
const bytes = await markdownToHwpx(md, { title: '운영체제 과제 안내', creator: 'dmi' });
writeFileSync(process.argv[2], bytes);
console.log('ok', bytes.length);
