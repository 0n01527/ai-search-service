// @vitest-environment jsdom
/** 취업 준비 화면: 공고·경험을 넣으면 갭 분석·면접·지원 현황·역량 지도가 이어진다 (가짜 API가 서버와 같은 core 규칙을 돌린다) */
import { render, screen, cleanup, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../src/App';
import { mockApiClient } from '../src/api/mock';
import { mockCareerDeps } from '../src/container';
import { tc } from './helpers';

afterEach(cleanup);

const POSTING = [
  '(주)호서테크 2027 신입 백엔드 개발자 채용',
  '모집 부문: 백엔드 개발 (신입, 정규직)',
  '[주요업무]',
  '- 사내 학사 관리 서비스의 API 개발과 운영',
  '[자격요건]',
  '- Java 또는 Python으로 웹 API를 만들어 본 경험',
  '- SQL로 데이터를 다룰 수 있는 분',
  '- 팀 프로젝트에서 협업해 본 경험',
  '[우대사항]',
  '- Docker 등 컨테이너로 배포해 본 경험',
  '[전형절차]',
  '서류 전형 → 코딩 테스트 → 실무 면접',
  '접수 기간: 2026.11.20 ~ 2099.12.05 18:00',
].join('\n');
const PROJECT = [
  '데이터베이스 팀 프로젝트 결과 보고서 (2025.03 ~ 2025.06)',
  '역할: 백엔드와 DB 설계 담당',
  '기존 카페 주문 관리가 엑셀로 되어 있어 주문 누락이 잦았다.',
  '저는 MySQL 스키마를 설계하고 Spring으로 주문 API를 구현했다.',
  '팀원과 매주 코드 리뷰를 하며 Git으로 협업했다.',
  '결과적으로 주문 조회 시간이 3초에서 0.4초로 단축되었다.',
].join('\n');

async function seeded(withExp = true) {
  const api = mockApiClient({ signedIn: true, processMs: 0, career: mockCareerDeps() });
  const add = (s: string, fileName: string, text: string, purpose?: 'posting' | 'experience') =>
    api.items.create({ meta: { fileName, mime: 'text/plain', size: text.length, sha256: s.repeat(64), kind: 'text', textLength: text.length }, chunks: [{ text }], storeOriginal: false, purpose });
  const p = await add('a', '호서테크 공고.txt', POSTING);
  if (withExp) await add('b', 'DB 프로젝트.txt', PROJECT, 'experience');
  return { api, postingId: p.item.id };
}

describe('공고 → 갭 분석', () => {
  it('공고 목록에 회사·직무·마감·준비도가 보이고, 열면 요구 항목마다 판정과 원문 근거가 있다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/postings']} locale="ko" />);
    // 요약 칸에도 같은 공고 링크가 있어서, 탑승권 카드를 고른다
    const link = (await screen.findAllByRole('link', { name: /호서테크/u })).find((l) => l.classList.contains('ticket'))!;
    // 읽어 주는 D-day 칩 + 장식인 탑승권 조각(화면 읽기에서 숨김)
    expect(within(link).getByText(/마감 \d+일 전/u)).toBeInTheDocument();
    expect(within(link).getByText(/D-\d+/u)).toBeInTheDocument();
    expect(link.querySelector('.stub')).toHaveAttribute("aria-hidden", "true");
    expect(within(link).getByRole('meter', { name: '준비도' })).toBeInTheDocument();
    await userEvent.click(link);
    expect(await screen.findByRole('heading', { level: 1, name: '호서테크' })).toBeInTheDocument();
    expect(await screen.findByText('SQL로 데이터를 다룰 수 있는 분', { selector: 'p' })).toBeInTheDocument();
    // 원문 근거는 형광펜으로
    expect(screen.getAllByText('SQL로 데이터를 다룰 수 있는 분', { selector: 'mark' }).length).toBeGreaterThan(0);
    expect(screen.getByText(/합격 가능성을 뜻하지 않아요/u)).toBeInTheDocument();
    expect(document.querySelectorAll('.gap-rows .kind-must').length).toBe(3);
    // 한눈에 보기: 갖춘 것 / 보완할 것, 그리고 먼저 할 일
    expect(screen.getByRole('heading', { name: /보완할 것/u })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '먼저 할 일' })).toBeInTheDocument();
  });
  it('판정을 바꾸면 "내가 정함"이 붙는다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/postings/it_1']} locale="ko" />);
    const docker = (await screen.findByText(/Docker 등 컨테이너/u, { selector: 'p' })).closest('li')!;
    // 경험 목록이 와야 충족·부분을 고를 수 있다
    await waitFor(() => expect(within(docker).getByRole('option', { name: '부분' })).toBeEnabled());
    await userEvent.selectOptions(within(docker).getByLabelText('판정'), '부분');
    await waitFor(() => expect(within(docker).getByText('내가 정함')).toBeInTheDocument());
  });
  it('경험이 없으면 경험을 넣으라고 안내하고, 충족은 고를 수 없다', async () => {
    const { api } = await seeded(false);
    render(<App container={tc(api)} memory={['/postings/it_1']} locale="ko" />);
    expect(await screen.findByText(/경험 카드가 없어 모두 부족/u)).toBeInTheDocument();
    const first = screen.getAllByLabelText('판정')[0] as HTMLSelectElement;
    expect(within(first).getByRole('option', { name: '충족' })).toBeDisabled();
  });
  it('없는 공고는 안내와 목록 링크', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/postings/nope']} locale="ko" />);
    expect(await screen.findByText('공고를 찾을 수 없어요')).toBeInTheDocument();
  });
});

describe('공고 붙여넣기 · 용도', () => {
  it('공고 화면에서 붙여넣으면 공고로 들어가 목록에 생긴다', async () => {
    const api = mockApiClient({ signedIn: true, processMs: 0, career: mockCareerDeps() });
    render(<App container={tc(api)} memory={['/postings']} locale="ko" />);
    expect(await screen.findByText('아직 넣은 공고가 없어요')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '공고 붙여넣기' }));
    const box = await screen.findByRole('dialog', { name: '공고 붙여넣기' });
    await userEvent.click(within(box).getByRole('textbox'));
    await userEvent.paste(POSTING);
    await userEvent.click(within(box).getByRole('button', { name: '저장' }));
    expect((await screen.findAllByRole('link', { name: /호서테크/u }, { timeout: 4000 })).length).toBeGreaterThan(0);
  });
  it('자료 화면에서 용도를 바꿀 수 있다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/items/it_2']} locale="ko" />);
    const group = await screen.findByRole('group', { name: '이 자료는' });
    expect(within(group).getByRole('button', { name: '내 경험' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(within(group).getByRole('button', { name: '기타' }));
    await waitFor(() => expect(within(group).getByRole('button', { name: '기타' })).toHaveAttribute('aria-pressed', 'true'));
  });
});

describe('경험 카드', () => {
  it('자료에서 나온 카드를 열어 결과 칸을 고치면 "내가 정함"이 남는다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/experiences']} locale="ko" />);
    const card = await screen.findByRole('link', { name: /출처: DB 프로젝트\.txt/u });
    await userEvent.click(card);
    const r = await screen.findByLabelText(/결과/u);
    await userEvent.clear(r);
    await userEvent.type(r, '조회 시간 87% 단축');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('저장했어요')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('내가 정함').length).toBeGreaterThan(0));
  });
  it('직접 쓴 카드를 만들고 지운다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/experiences']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '직접 쓰기' }));
    await userEvent.type(screen.getByLabelText('제목'), '카페 아르바이트');
    await userEvent.click(screen.getByRole('button', { name: '만들기' }));
    expect(await screen.findByDisplayValue('카페 아르바이트')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '카드 지우기' }));
    await userEvent.click(screen.getAllByRole('button', { name: '카드 지우기' }).at(-1)!);
    expect(await screen.findByRole('heading', { level: 1, name: '경험 카드' })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('카페 아르바이트')).toBeNull());
  });
});

describe('면접 · 지원 현황 · 역량 지도', () => {
  it('면접 질문에 답을 쓰고 점검하면 피드백이 나온다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/interview/it_1']} locale="ko" />);
    const answers = await screen.findAllByLabelText('내 답');
    expect(answers.length).toBeGreaterThanOrEqual(3);
    await userEvent.type(answers[0]!, '열심히 했습니다.');
    await userEvent.click(screen.getAllByRole('button', { name: '답 점검' })[0]!);
    expect(await screen.findByRole('list', { name: '점검 결과' })).toBeInTheDocument();
  });
  it('보드에서 → 를 누르면 다음 단계로 옮겨진다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/board']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: '호서테크: 지원(으)로 옮기기' }));
    const col = screen.getByRole('region', { name: /^지원/u });
    await waitFor(() => expect(within(col).getByText('호서테크')).toBeInTheDocument());
  });
  it('역량 지도: 공고를 고르면 경험 없는 필수 역량을 알려 주고, 점을 누르면 내 경험이 보인다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/map']} locale="ko" />);
    await userEvent.selectOptions(await screen.findByLabelText('공고와 비교'), await screen.findByRole('option', { name: /호서테크/u }));
    expect(await screen.findByRole('heading', { name: '경험이 없는 필수 역량' })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /SQL/u }));
    expect(await screen.findByRole('link', { name: '데이터베이스 팀 프로젝트 결과 보고서' })).toBeInTheDocument();
  });
});

describe('자소서 도우미 · 역량 합치기', () => {
  it('문항을 넣고 점검하면 어울리는 카드와 글자 수 점검이 나온다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/essay?posting=it_1']} locale="ko" />);
    await userEvent.type(await screen.findByLabelText('문항'), 'SQL로 문제를 해결한 경험');
    await userEvent.clear(screen.getByLabelText('글자 수 제한 (공백 포함)'));
    await userEvent.type(screen.getByLabelText('글자 수 제한 (공백 포함)'), '100');
    await userEvent.type(screen.getByLabelText('내 초안'), '저는 MySQL로 조회 시간을 줄였습니다.');
    await userEvent.click(screen.getByRole('button', { name: '카드 고르고 점검' }));
    expect(await screen.findByRole('link', { name: '데이터베이스 팀 프로젝트 결과 보고서' })).toBeInTheDocument();
    const fb = screen.getByRole('list', { name: '점검 결과' });
    expect(within(fb).getByText(/제한 100자의 70%/u)).toBeInTheDocument();
  });
  it('역량 지도에서 직무 역량을 다른 역량과 합친다', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/map']} locale="ko" />);
    await userEvent.click(await screen.findByRole('button', { name: /Git/u }));
    await userEvent.selectOptions(await screen.findByLabelText('같은 역량이면 합치기'), screen.getByRole('option', { name: 'Java·Spring' }));
    await userEvent.click(screen.getByRole('button', { name: '합치기' }));
    expect(await screen.findByText(/합쳤어요/u)).toBeInTheDocument();
  });
});

describe('추천: 오늘 할 일 · 맞춤 추천', () => {
  it('홈의 오늘 할 일: 경험이 없으면 경험 넣기와 공고의 부족한 필수 항목을 이유와 함께', async () => {
    const { api } = await seeded(false);
    render(<App container={tc(api)} memory={['/']} locale="ko" />);
    const box = await screen.findByRole('region', { name: '오늘 할 일' });
    expect(await within(box).findByText('경험 자료를 넣어 보세요')).toBeInTheDocument();
    expect(within(box).getByText('호서테크 부족한 필수 항목 보완')).toBeInTheDocument();
    expect(within(box).getByText(/에 맞는 경험이 아직 없어요 · 준비도 0%/u)).toBeInTheDocument();
  });
  it('공고 화면의 맞춤 추천: 부족한 역량을 메울 내 메모를 카드로 만들고, 비슷한 공고를 보여 준다', async () => {
    const { api } = await seeded();
    const add = (s: string, fileName: string, text: string, purpose: 'posting' | 'other') =>
      api.items.create({ meta: { fileName, mime: 'text/plain', size: text.length, sha256: s.repeat(64), kind: 'text', textLength: text.length }, chunks: [{ text }], storeOriginal: false, purpose });
    await add('c', '누리 공고.txt', '(주)누리소프트 신입 채용\n[자격요건]\n- SQL 기본 문법\n- Git으로 협업해 본 분\n접수 기간: 2026.11.20 ~ 2099.12.20', 'posting');
    await add('d', 'Docker 메모.txt', '개인 공부 메모. Docker 컨테이너로 블로그를 배포해 봤다.', 'other');
    render(<App container={tc(api)} memory={['/postings/it_1']} locale="ko" />);
    const box = await screen.findByRole('region', { name: '맞춤 추천' });
    expect(within(box).getByRole('link', { name: /누리소프트/u })).toBeInTheDocument();
    expect(within(box).getByText(/요구 역량 \d+% 겹침/u)).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: 'Docker 메모' })).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: '카드로 만들기' }));
    expect(await screen.findByText(/경험 카드로 만들었어요/u)).toBeInTheDocument();
  });
});

describe('대화 연습: 꼬리질문 훈련 · 20분 모의 대화', () => {
  it('카드를 고르면 그 카드로 시작하고, 팀 이야기만 하면 "본인이 직접 한 일"을 파고든다', async () => {
    const { api } = await seeded();
    const card = (await api.career.experiences())[0]!;
    render(<App container={tc(api)} memory={[`/practice?card=${encodeURIComponent(card.id)}`]} locale="ko" />);
    expect(await screen.findByText(/“데이터베이스 팀 프로젝트 결과 보고서”에서 가장 어려웠던 문제/u)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '꼬리질문이 들어올 곳' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('내 답'), '우리 팀이 주문 시스템을 만들었습니다.');
    await userEvent.click(screen.getByRole('button', { name: '답하고 다음 꼬리질문' }));
    expect(await screen.findByText(/본인이 직접 한 일만 따로/u)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('내 답'), '잘 기억이 안 납니다.');
    await userEvent.click(screen.getByRole('button', { name: '답하고 다음 꼬리질문' }));
    expect(await screen.findByText(/이 단계에서 막혔어요/u)).toBeInTheDocument();
  });
  it('20분 모의 대화: 네 단계 계획을 보여 주고, 시작하면 시계와 질문, 마치면 계획 대비 시간', async () => {
    const { api } = await seeded();
    render(<App container={tc(api)} memory={['/practice?mode=mock&posting=it_1']} locale="ko" />);
    expect(await screen.findByText('인생 이야기와 결정')).toBeInTheDocument();
    expect(screen.getByText('가장 어려웠던 문제')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '20분 시작' }));
    expect(await screen.findByText('4:00')).toBeInTheDocument();
    for (let i = 0; i < 3; i++) await userEvent.click(screen.getByRole('button', { name: '다음 단계' }));
    await userEvent.click(screen.getByRole('button', { name: '마치기' }));
    expect(await screen.findByText(/모의 대화를 마쳤어요/u)).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
  it('떠오른 생각 메모: 적으면 어느 단계에서 썼는지와 함께 남고, 다른 탭과 다시 열어도 보이고, 지울 수 있다', async () => {
    const { api } = await seeded();
    const card = (await api.career.experiences())[0]!;
    const view = render(<App container={tc(api)} memory={[`/practice?card=${encodeURIComponent(card.id)}`]} locale="ko" />);
    const box = await screen.findByRole('region', { name: '떠오른 생각 메모' });
    expect(within(box).getByText('아직 메모가 없어요.')).toBeInTheDocument();
    const add = within(box).getByRole('button', { name: '메모 남기기' });
    expect(add).toBeDisabled();
    await userEvent.type(within(box).getByLabelText('메모'), '조회 3초→0.4초, 왜 인덱스였는지 먼저 말하기');
    await userEvent.click(add);
    const item = await within(box).findByText('조회 3초→0.4초, 왜 인덱스였는지 먼저 말하기');
    expect(item.closest('li')).toHaveTextContent(/1단계 · 데이터베이스 팀 프로젝트/u);
    expect(within(box).getByLabelText('메모')).toHaveValue('');
    // Ctrl+Enter로도 바로 남긴다
    await userEvent.type(within(box).getByLabelText('메모'), '역질문 하나 준비{Control>}{Enter}{/Control}');
    expect(await within(box).findByText('역질문 하나 준비')).toBeInTheDocument();
    // 다시 열어도 남아 있다 (모의 대화 탭에서도 같은 메모)
    view.unmount();
    render(<App container={tc(api)} memory={['/practice?mode=mock']} locale="ko" />);
    const again = await screen.findByRole('region', { name: '떠오른 생각 메모' });
    expect(await within(again).findByText('조회 3초→0.4초, 왜 인덱스였는지 먼저 말하기')).toBeInTheDocument();
    await userEvent.click(within(again).getByRole('button', { name: '메모 지우기: 역질문 하나 준비' }));
    await waitFor(() => expect(within(again).queryByText('역질문 하나 준비')).not.toBeInTheDocument());
    expect((await api.career.notes()).map((n) => n.text)).toEqual(['조회 3초→0.4초, 왜 인덱스였는지 먼저 말하기']);
  });
  it('경험 카드 화면에 꼬리질문 대비 점검이 있다', async () => {
    const { api } = await seeded();
    const card = (await api.career.experiences())[0]!;
    render(<App container={tc(api)} memory={[`/experiences/${encodeURIComponent(card.id)}`]} locale="ko" />);
    const box = await screen.findByRole('region', { name: '꼬리질문이 들어올 곳' });
    expect(within(box).getByText('본인 역할')).toBeInTheDocument();
    expect(within(box).getByRole('link', { name: '이 카드로 꼬리질문 훈련' })).toBeInTheDocument();
  });
});
