/**
 * CS 기본기 (2026-12): 신입 개발자 기술면접은 운영체제·네트워크·DB·자료구조 개념을 거의 꼭 묻고,
 * 요즘은 "외운 정의"보다 "그 개념을 내 프로젝트에서 어디에 썼는가"로 이어 묻는다 (AI 없이도 원리를 아는지).
 * 그래서 질문은 개념 + 내 경험 연결로 만들고, 답 점검은 핵심어와 경험 연결을 본다. 정답을 채점하지는 않는다.
 */
import type { Locale } from '../domain/types';
import type { Experience, Requirement } from './types';
import { tagCompetencies } from './competencies';
import { fillKo } from '../domain/util';

export type CsArea = 'os' | 'network' | 'db' | 'ds' | 'web' | 'lang' | 'security' | 'arch';
export interface CsTopic {
  id: string;
  area: CsArea;
  q: { ko: string; en: string };
  /** 좋은 답에 보통 들어가는 핵심어 (하나라도 있으면 개념을 짚은 것으로 본다) */
  keys: string[];
  /** 개념 이름: 내 경험 카드에 이 말이 나오면 그 카드와 잇는다 */
  terms: string[];
  /** 이 역량이 공고에 있으면 이 주제를 먼저 묻는다 */
  competencies: string[];
}

export const CS_AREAS: { key: CsArea; ko: string; en: string }[] = [
  { key: 'os', ko: '운영체제', en: 'Operating systems' },
  { key: 'network', ko: '네트워크', en: 'Networking' },
  { key: 'db', ko: '데이터베이스', en: 'Databases' },
  { key: 'ds', ko: '자료구조·알고리즘', en: 'Data structures & algorithms' },
  { key: 'web', ko: '웹', en: 'Web' },
  { key: 'lang', ko: '언어·객체지향', en: 'Languages & OOP' },
  { key: 'security', ko: '보안', en: 'Security' },
  { key: 'arch', ko: '컴퓨터 구조', en: 'Computer architecture' },
];

export const CS_TOPICS: CsTopic[] = [
  { id: 'os-process-thread', terms: ['스레드', 'thread', '멀티스레드', '프로세스'], area: 'os', competencies: ['java', 'c_cpp', 'linux_network'], keys: ['메모리', '공유', '스택', '힙', '문맥', '컨텍스트', 'context', 'memory', 'share', 'stack'], q: { ko: '프로세스와 스레드의 차이를 설명해 주세요.', en: 'Explain the difference between a process and a thread.' } },
  { id: 'os-deadlock', terms: ['데드락', '교착', 'deadlock'], area: 'os', competencies: ['java', 'c_cpp'], keys: ['상호 배제', '상호배제', '점유', '대기', '비선점', '순환', 'mutual', 'hold', 'circular', '락', 'lock'], q: { ko: '교착 상태(데드락)는 언제 생기고, 어떻게 막을 수 있나요?', en: 'When does a deadlock happen, and how can you prevent it?' } },
  { id: 'os-sync', terms: ['동기화', '뮤텍스', 'race condition', '동시성', 'concurrency'], area: 'os', competencies: ['java', 'c_cpp', 'python'], keys: ['임계', '뮤텍스', '세마포어', 'mutex', 'semaphore', 'critical', '경쟁', 'race', 'synchronized', '락', 'lock'], q: { ko: '여러 스레드가 같은 데이터를 바꿀 때 생기는 문제와 해결 방법을 말해 주세요.', en: 'What goes wrong when several threads change the same data, and how do you fix it?' } },
  { id: 'os-memory', terms: ['가상 메모리', '페이징', 'paging', '메모리 관리'], area: 'os', competencies: ['c_cpp', 'linux_network'], keys: ['페이지', '가상', '스왑', 'page', 'virtual', 'swap', '물리', 'physical', 'mmu'], q: { ko: '가상 메모리와 페이징이 무엇이고 왜 필요한지 설명해 주세요.', en: 'What are virtual memory and paging, and why do we need them?' } },
  { id: 'net-tcp-udp', terms: ['tcp', 'udp', '소켓', 'socket'], area: 'network', competencies: ['linux_network', 'c_cpp', 'mobile'], keys: ['연결', '신뢰', '순서', '핸드셰이크', 'handshake', '재전송', 'connection', 'reliable', 'order', '빠르', 'fast'], q: { ko: 'TCP와 UDP의 차이와, 각각 어디에 쓰는지 설명해 주세요.', en: 'Explain the difference between TCP and UDP and where each is used.' } },
  { id: 'net-url-flow', terms: ['dns', '브라우저', '렌더링'], area: 'network', competencies: ['javascript', 'linux_network', 'cloud'], keys: ['dns', 'tcp', 'http', 'ip', '렌더', 'render', '요청', 'request', '응답', 'response'], q: { ko: '브라우저 주소창에 주소를 입력하고 화면이 뜨기까지 무슨 일이 일어나나요?', en: 'What happens from typing a URL in the browser until the page shows up?' } },
  { id: 'net-http-https', terms: ['https', 'ssl', 'tls', '인증서'], area: 'network', competencies: ['javascript', 'security', 'cloud'], keys: ['암호', 'tls', 'ssl', '인증서', 'certificate', 'encrypt', '대칭', '공개키', 'public key'], q: { ko: 'HTTP와 HTTPS의 차이, HTTPS가 안전한 이유를 설명해 주세요.', en: 'What is the difference between HTTP and HTTPS, and why is HTTPS safe?' } },
  { id: 'net-socket', terms: ['소켓', 'socket', 'select', 'epoll', '채팅 서버'], area: 'network', competencies: ['linux_network', 'c_cpp'], keys: ['bind', 'listen', 'accept', 'connect', '포트', 'port', 'select', 'epoll', '다중', '블로킹', 'blocking'], q: { ko: '소켓 서버가 여러 클라이언트의 접속을 동시에 처리하는 방법을 설명해 주세요.', en: 'How does a socket server handle many clients at once?' } },
  { id: 'db-index', terms: ['인덱스', 'index', '쿼리 최적화', '조회 속도'], area: 'db', competencies: ['sql', 'java', 'ai_data'], keys: ['b-tree', 'b트리', 'b+', '트리', 'tree', '정렬', 'sort', '탐색', 'search', '쓰기', 'write', '풀 스캔', 'full scan'], q: { ko: 'DB 인덱스가 조회를 빠르게 하는 원리와, 인덱스의 단점을 말해 주세요.', en: 'How does a database index speed up reads, and what does it cost?' } },
  { id: 'db-transaction', terms: ['트랜잭션', 'transaction', '동시 주문', '재고'], area: 'db', competencies: ['sql', 'java'], keys: ['원자', '일관', '고립', '격리', '지속', 'acid', 'atomic', 'consisten', 'isolation', 'durab', '롤백', 'rollback', '커밋', 'commit'], q: { ko: '트랜잭션과 ACID를 설명해 주세요. 언제 트랜잭션이 필요했나요?', en: 'Explain transactions and ACID. When did you need a transaction?' } },
  { id: 'db-normalize', terms: ['정규화', 'normaliz', '스키마 설계', 'erd'], area: 'db', competencies: ['sql'], keys: ['중복', '이상', 'anomal', 'duplicate', '정규형', 'normal form', '조인', 'join', '반정규', 'denormal'], q: { ko: '정규화는 왜 하고, 일부러 반정규화하는 경우는 언제인가요?', en: 'Why do we normalize tables, and when would you denormalize on purpose?' } },
  { id: 'db-sql-nosql', terms: ['nosql', 'mongodb', 'redis', 'firebase'], area: 'db', competencies: ['sql', 'cloud', 'ai_data'], keys: ['스키마', 'schema', '확장', 'scale', '관계', 'relation', '문서', 'document', 'key-value', '일관', 'consisten'], q: { ko: '관계형 DB와 NoSQL의 차이, 어떤 기준으로 고르는지 말해 주세요.', en: 'How do relational databases and NoSQL differ, and how do you choose?' } },
  { id: 'ds-array-list', terms: ['배열', '연결 리스트', 'linked list', 'arraylist'], area: 'ds', competencies: ['java', 'python', 'c_cpp'], keys: ['연속', '인덱스', 'index', '삽입', '삭제', 'insert', 'delete', 'o(1)', 'o(n)', '포인터', 'pointer'], q: { ko: '배열과 연결 리스트의 차이와, 각각 어떤 상황에 유리한지 설명해 주세요.', en: 'Compare arrays and linked lists, and when each is better.' } },
  { id: 'ds-hash', terms: ['해시', 'hash', 'hashmap', '딕셔너리', 'dictionary'], area: 'ds', competencies: ['java', 'python', 'javascript'], keys: ['해시 함수', '해시함수', 'hash function', '충돌', 'collision', '체이닝', 'chaining', 'o(1)', '버킷', 'bucket'], q: { ko: '해시 테이블은 어떻게 동작하고, 충돌은 어떻게 처리하나요?', en: 'How does a hash table work, and how are collisions handled?' } },
  { id: 'ds-complexity', terms: ['시간 복잡도', '복잡도', '성능 개선', '최적화'], area: 'ds', competencies: ['python', 'java', 'ai_data'], keys: ['빅오', 'big-o', 'o(', '시간 복잡도', 'time complexity', '공간', 'space', '최악', 'worst'], q: { ko: '시간 복잡도를 설명하고, 직접 짠 코드에서 복잡도를 줄여 본 경험을 말해 주세요.', en: 'Explain time complexity and a time you reduced it in your own code.' } },
  { id: 'ds-bfs-dfs', terms: ['bfs', 'dfs', '그래프', 'graph', '탐색'], area: 'ds', competencies: ['python', 'java', 'c_cpp'], keys: ['큐', 'queue', '스택', 'stack', '재귀', 'recurs', '최단', 'shortest', '방문', 'visit'], q: { ko: 'BFS와 DFS의 차이와, 각각 어떤 문제에 쓰는지 설명해 주세요.', en: 'Explain BFS vs DFS and what problems each suits.' } },
  { id: 'web-rest', terms: ['rest', 'api', '엔드포인트', 'endpoint'], area: 'web', competencies: ['java', 'javascript', 'python'], keys: ['자원', 'resource', 'get', 'post', 'put', 'delete', '상태 코드', 'status code', 'uri', 'url', '무상태', 'stateless'], q: { ko: 'REST API를 설계할 때 지키는 원칙과, 직접 만든 API에서 어떻게 했는지 말해 주세요.', en: 'What principles do you follow when designing a REST API, and how did you apply them?' } },
  { id: 'web-session-token', terms: ['jwt', '세션', 'session', '로그인', '인증'], area: 'web', competencies: ['java', 'javascript', 'security'], keys: ['쿠키', 'cookie', '세션', 'session', 'jwt', '토큰', 'token', '서버', 'server', '만료', 'expir', '서명', 'sign'], q: { ko: '세션과 토큰(JWT) 인증의 차이와 장단점을 설명해 주세요.', en: 'Compare session-based and token (JWT) authentication.' } },
  { id: 'web-cors', terms: ['cors', '프론트', 'fetch'], area: 'web', competencies: ['javascript'], keys: ['출처', 'origin', '도메인', 'domain', '프리플라이트', 'preflight', 'options', '헤더', 'header'], q: { ko: 'CORS 오류는 왜 생기고 어떻게 해결하나요?', en: 'Why do CORS errors happen, and how do you fix them?' } },
  { id: 'lang-oop', terms: ['객체지향', 'oop', '클래스', 'class', '인터페이스'], area: 'lang', competencies: ['java', 'c_cpp', 'python', 'mobile'], keys: ['캡슐화', '상속', '다형성', '추상화', 'encapsul', 'inherit', 'polymorph', 'abstract', '인터페이스', 'interface'], q: { ko: '객체지향의 특징을 설명하고, 내 코드에서 다형성이나 캡슐화를 쓴 부분을 말해 주세요.', en: 'Explain object-oriented principles and where you used polymorphism or encapsulation.' } },
  { id: 'lang-gc', terms: ['가비지', 'gc', '메모리 누수', 'memory leak'], area: 'lang', competencies: ['java', 'javascript', 'python'], keys: ['가비지', 'garbage', '참조', 'reference', '힙', 'heap', '세대', 'generation', '누수', 'leak'], q: { ko: '가비지 컬렉션은 어떻게 동작하고, 메모리 누수는 왜 생기나요?', en: 'How does garbage collection work, and why do memory leaks still happen?' } },
  { id: 'sec-injection', terms: ['sql 인젝션', 'xss', 'injection', '보안'], area: 'security', competencies: ['security', 'sql', 'java', 'javascript'], keys: ['바인딩', 'binding', 'prepared', '파라미터', 'parameter', '이스케이프', 'escape', '검증', 'validat', 'xss', 'csrf'], q: { ko: 'SQL 인젝션과 XSS가 무엇이고, 내 서비스에서 어떻게 막았는지 말해 주세요.', en: 'What are SQL injection and XSS, and how did you prevent them in your work?' } },
  { id: 'sec-password', terms: ['비밀번호', 'password', '암호화', 'bcrypt'], area: 'security', competencies: ['security'], keys: ['해시', 'hash', '솔트', 'salt', 'bcrypt', 'pbkdf2', 'argon', '단방향', 'one-way'], q: { ko: '비밀번호는 어떻게 저장해야 하고, 왜 그렇게 하나요?', en: 'How should passwords be stored, and why?' } },
  { id: 'arch-cache', terms: ['캐시', 'cache', 'redis'], area: 'arch', competencies: ['c_cpp', 'cloud'], keys: ['지역성', 'locality', '적중', 'hit', '미스', 'miss', '계층', 'hierarchy', '레지스터', 'register'], q: { ko: '캐시가 빠른 이유(지역성)를 설명하고, 캐시를 써서 성능을 높인 경험이 있다면 말해 주세요.', en: 'Why are caches fast (locality)? Have you sped something up with a cache?' } },
];
const BY_ID = new Map(CS_TOPICS.map((t) => [t.id, t]));
export const csTopic = (id: string | undefined) => (id ? BY_ID.get(id) : undefined);

/** 직무 이름으로 기본 주제 (공고 요구에 기술이 안 보일 때) */
function roleDefaults(role: string): string[] {
  const r = role.toLowerCase();
  if (/백엔드|서버|backend|server/u.test(r)) return ['db-index', 'net-tcp-udp', 'os-process-thread'];
  if (/프론트|웹|front|web/u.test(r)) return ['net-url-flow', 'web-cors', 'ds-hash'];
  if (/데이터|분석|ai|ml|data/u.test(r)) return ['db-index', 'ds-complexity', 'db-sql-nosql'];
  if (/보안|security/u.test(r)) return ['sec-injection', 'net-http-https', 'sec-password'];
  if (/앱|모바일|android|ios|mobile/u.test(r)) return ['lang-oop', 'net-tcp-udp', 'os-process-thread'];
  return ['os-process-thread', 'ds-hash', 'net-tcp-udp'];
}

/** 공고 요구·직무에서 물을 CS 주제를 고른다 (갈래가 겹치지 않게) */
export function pickCsTopics(a: { reqs: Pick<Requirement, 'text' | 'competencyId'>[]; role: string; max?: number }): CsTopic[] {
  const max = a.max ?? 2;
  const want: string[] = [];
  for (const r of a.reqs) for (const k of [r.competencyId, ...tagCompetencies(r.text)]) if (k && !want.includes(k)) want.push(k);
  // 공고 기술과 겹칠수록, 그리고 그 직무 면접에서 가장 흔히 묻는 주제(직무 기본)일수록 먼저
  const typical = roleDefaults(a.role);
  const scored = CS_TOPICS.map((t, i) => {
    const fit = t.competencies.reduce((s, c) => s + (want.includes(c) ? 10 - Math.min(9, want.indexOf(c)) : 0), 0);
    return { t, score: fit + (fit && typical.includes(t.id) ? 15 : 0), i };
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score || x.i - y.i).map((x) => x.t);
  const out: CsTopic[] = [];
  for (const t of [...scored, ...typical.map((id) => BY_ID.get(id)!)]) {
    if (out.length >= max) break;
    if (!out.some((o) => o.id === t.id || o.area === t.area)) out.push(t);
  }
  return out;
}

/** 이 주제에 쓸 만한 내 경험 카드 (역량이 겹치거나 핵심어가 나오는 카드) */
export function csExperience(t: CsTopic, exps: Experience[]): Experience | undefined {
  const text = (e: Experience) => [e.title, e.star?.s, e.star?.t, e.star?.a, e.star?.r, ...(e.skills ?? [])].filter(Boolean).join(' ').toLowerCase();
  return exps.find((e) => t.terms.some((k) => text(e).includes(k.toLowerCase())))
    ?? exps.find((e) => (e.competencyIds ?? []).some((c) => t.competencies.includes(c)));
}

const LINK = {
  ko: { withExp: '{q} {exp}에서 이 개념이 실제로 쓰인 부분과 이어서 말해 주세요.', noExp: '{q} 직접 만든 코드나 과제에서 이 개념을 쓴 적이 있다면 함께 말해 주세요.' },
  en: { withExp: '{q} Connect it to where this concept showed up in {exp}.', noExp: '{q} If you used it in your own code or coursework, tell me about that too.' },
};
export function csQuestionText(t: CsTopic, exp: Pick<Experience, 'title'> | undefined, locale: Locale): string {
  const L = locale === 'en' ? 'en' : 'ko';
  return fillKo(exp ? LINK[L].withExp : LINK[L].noExp, { q: t.q[L], exp: exp?.title ?? '' });
}

const REVIEW = {
  ko: {
    short: '개념 설명이 너무 짧아요. 정의 한 문장, 왜 그런지 한 문장, 내 경험 한 문장으로 나눠 보세요.',
    noKey: '핵심 개념어가 안 보여요. 예: {keys}. 외운 말보다 원리를 내 말로 설명해 보세요.',
    noExp: '개념 설명만 있고 내가 쓴 경험이 없어요. "카페 주문 서비스에서 ~해서 ~가 됐다"처럼 이어 보세요.',
    good: '개념과 내 경험이 이어져 있어요. 면접관이 "다른 방법은?"이라고 물을 때를 대비해 대안 하나를 떠올려 두세요.',
  },
  en: {
    short: 'Too short. Try one sentence for the definition, one for why, one from your own work.',
    noKey: 'Key terms are missing, e.g. {keys}. Explain the idea in your own words, not a memorized line.',
    noExp: 'You explained the concept but not where you used it. Connect it: "In my project, I … so …".',
    good: 'Concept and experience are connected. Prepare one alternative in case they ask "what else could you do?".',
  },
};
const EXP_HINT = /(제가|저는|프로젝트|과제|만들|구현|썼|사용했|적용|팀|서비스|i built|i used|my project|we built|implemented|in my)/iu;

/** CS 답 점검: 길이, 핵심어, 내 경험 연결. 맞고 틀림을 채점하지 않는다 */
export function reviewCsAnswer(answer: string, t: CsTopic, locale: Locale): string[] {
  const L = REVIEW[locale === 'en' ? 'en' : 'ko'];
  const a = answer.trim();
  const out: string[] = [];
  if (a.length < 80) out.push(L.short);
  const low = a.toLowerCase();
  if (!t.keys.some((k) => low.includes(k.toLowerCase()))) out.push(fillKo(L.noKey, { keys: t.keys.filter((k) => /[가-힣]/u.test(k) === (locale !== 'en')).slice(0, 3).join(', ') || t.keys.slice(0, 3).join(', ') }));
  if (!EXP_HINT.test(a)) out.push(L.noExp);
  if (!out.length) out.push(L.good);
  return out;
}
