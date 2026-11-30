/**
 * 역량 사전 (설계서 J-07): 공통 역량은 NCS 직업기초능력 10개로 시작하고, 직무 역량(기술)은 공고에서 나오면 더한다.
 * 같은 말을 같은 역량으로 묶는 것(동의어)이 공고와 경험을 잇는 열쇠다.
 */
export interface CompetencySeed { key: string; name: string; nameEn: string; kind: 'common' | 'job'; aliases: string[] }

export const NCS_COMMON: CompetencySeed[] = [
  { key: 'communication', name: '의사소통능력', nameEn: 'Communication', kind: 'common', aliases: ['의사소통', '커뮤니케이션', '소통', '발표', '설명해', '설명한', '전달', '보고서 작성', '문서 작성', 'communication', 'presentation', 'writing'] },
  { key: 'numeracy', name: '수리능력', nameEn: 'Numeracy', kind: 'common', aliases: ['수리', '통계', '데이터 해석', '계산', 'statistics', 'numeracy'] },
  { key: 'problem_solving', name: '문제해결능력', nameEn: 'Problem solving', kind: 'common', aliases: ['문제해결', '문제 해결', '해결해', '해결한', '개선안', '분석적 사고', '논리적 사고', '트러블슈팅', 'problem solving', 'troubleshooting', 'analytical'] },
  { key: 'self_development', name: '자기개발능력', nameEn: 'Self-development', kind: 'common', aliases: ['자기개발', '자기주도', '학습 능력', '성장', 'self-motivated', 'learning'] },
  { key: 'resource_management', name: '자원관리능력', nameEn: 'Resource management', kind: 'common', aliases: ['자원관리', '일정 관리', '예산', '시간 관리', 'resource', 'budget', 'scheduling'] },
  { key: 'interpersonal', name: '대인관계능력', nameEn: 'Interpersonal skills', kind: 'common', aliases: ['대인관계', '협업', '팀워크', '협력', '갈등', '리더십', '고객 응대', 'teamwork', 'collaboration', 'leadership', 'customer'] },
  { key: 'information', name: '정보능력', nameEn: 'Information literacy', kind: 'common', aliases: ['정보능력', '컴퓨터 활용', '엑셀', 'excel', '정보 검색', 'office', 'ms office', '컴활'] },
  { key: 'technology', name: '기술능력', nameEn: 'Technical skills', kind: 'common', aliases: ['기술능력', '기술 이해', '기술 적용', 'technical'] },
  { key: 'organization', name: '조직이해능력', nameEn: 'Organizational understanding', kind: 'common', aliases: ['조직이해', '조직 이해', '비즈니스 이해', '업무 이해', '경영 이해', 'business understanding'] },
  { key: 'ethics', name: '직업윤리', nameEn: 'Work ethics', kind: 'common', aliases: ['직업윤리', '책임감', '성실', '윤리', '보안 의식', 'ethics', 'integrity', 'responsibility'] },
];

/** 공고에 자주 나오는 기술 역량 (직무 역량 씨앗). 공고에서 새로 나오면 사용자 사전에 더해진다 */
export const JOB_SEEDS: CompetencySeed[] = [
  { key: 'sql', name: 'SQL·데이터베이스', nameEn: 'SQL & databases', kind: 'job', aliases: ['sql', 'mysql', 'postgresql', 'oracle', 'db', '데이터베이스', 'rdbms', '쿼리'] },
  { key: 'java', name: 'Java·Spring', nameEn: 'Java & Spring', kind: 'job', aliases: ['java', 'spring', 'spring boot', 'jpa', '자바', '스프링'] },
  { key: 'python', name: 'Python', nameEn: 'Python', kind: 'job', aliases: ['python', '파이썬', 'pandas', 'django', 'fastapi', 'flask'] },
  { key: 'javascript', name: 'JavaScript·웹 프론트엔드', nameEn: 'JavaScript & web frontend', kind: 'job', aliases: ['javascript', 'typescript', 'react', 'vue', 'html', 'css', '자바스크립트', '프론트엔드', 'frontend'] },
  { key: 'c_cpp', name: 'C·C++', nameEn: 'C & C++', kind: 'job', aliases: ['c언어', 'c++', 'cpp', '임베디드', 'embedded', 'c/c++'] },
  { key: 'cloud', name: '클라우드·배포', nameEn: 'Cloud & deployment', kind: 'job', aliases: ['aws', 'gcp', 'azure', 'docker', 'kubernetes', 'k8s', 'ci/cd', '클라우드', '컨테이너', '배포', 'devops'] },
  { key: 'linux_network', name: '리눅스·네트워크', nameEn: 'Linux & networking', kind: 'job', aliases: ['linux', '리눅스', '네트워크', 'tcp', 'udp', 'tcp/ip', '소켓', 'socket', 'network', 'unix'] },
  // 2026: 공고 셋 중 둘에 AI 키워드, AI 코딩 도구가 기본 스펙이 됐다 (모델 만들기인 ai_data와 따로)
  { key: 'ai_tools', name: 'AI 도구 활용', nameEn: 'Using AI tools', kind: 'job', aliases: ['ai 코딩', 'ai 도구', 'ai 활용', 'ai를 활용', 'ai를 도구', '생성형 ai 활용', 'copilot', 'github copilot', 'cursor', 'claude', 'claude code', 'chatgpt', 'gpt', 'gemini', 'codex', '코파일럿', '챗gpt', '클로드', '프롬프트', 'prompt', '바이브 코딩', '바이브코딩', 'vibe coding', 'llm 활용', 'agentic', 'ai 에이전트'] },
  { key: 'ai_data', name: 'AI·데이터 분석', nameEn: 'AI & data analysis', kind: 'job', aliases: ['머신러닝', '딥러닝', 'machine learning', 'deep learning', 'ai', '인공지능', '데이터 분석', 'data analysis', 'llm', '생성형 ai', 'pytorch', 'tensorflow'] },
  { key: 'mobile', name: '모바일 앱', nameEn: 'Mobile apps', kind: 'job', aliases: ['android', 'ios', 'kotlin', 'swift', 'flutter', 'react native', '안드로이드', '모바일'] },
  { key: 'git', name: 'Git·협업 도구', nameEn: 'Git & collaboration tools', kind: 'job', aliases: ['git', 'github', 'gitlab', 'jira', '형상관리', '코드 리뷰', 'code review'] },
  { key: 'security', name: '정보보안', nameEn: 'Information security', kind: 'job', aliases: ['보안', 'security', '정보보안', '취약점', '모의해킹', 'isms'] },
  { key: 'english', name: '영어', nameEn: 'English', kind: 'job', aliases: ['영어', 'english', 'toeic', '토익', 'opic', '오픽', 'toeic speaking', '비즈니스 영어'] },
  { key: 'certificate_it', name: '정보처리 자격', nameEn: 'IT certificate', kind: 'job', aliases: ['정보처리기사', '정보처리산업기사', '정보처리', 'sqld', 'adsp', '네트워크관리사', 'ccna'] },
];

export const ALL_SEEDS: CompetencySeed[] = [...NCS_COMMON, ...JOB_SEEDS];

const norm = (s: string) => s.toLowerCase().replace(/\s+/gu, ' ').trim();
/** 영문·숫자 별칭은 단어 경계로 (짧은 'ai'가 'mail'에 걸리지 않게), 한글은 포함으로 */
function hasAlias(text: string, alias: string): boolean {
  const a = norm(alias);
  if (/^[a-z0-9+#/.\- ]+$/u.test(a)) {
    const esc = a.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${esc}($|[^a-z0-9])`, 'u').test(text);
  }
  return text.includes(a);
}

/** 문장에 나오는 역량들 (사전 순서, 중복 없이) */
export function tagCompetencies(text: string, seeds: Pick<CompetencySeed, 'key' | 'name' | 'aliases'>[] = ALL_SEEDS): string[] {
  const t = norm(text);
  const out: string[] = [];
  for (const s of seeds) if ([s.name, ...s.aliases].some((a) => hasAlias(t, a))) out.push(s.key);
  return out;
}

/** 문장에 나오는 기술 이름 (원래 표기 그대로, 카드의 "쓴 기술") */
export function findSkills(text: string): string[] {
  const t = norm(text);
  const out = new Set<string>();
  for (const s of JOB_SEEDS) for (const a of s.aliases) if (/^[a-z0-9+#/.\- ]+$/u.test(a) && a.length > 1 && hasAlias(t, a)) out.add(a);
  // 대표 표기로 (sql → SQL, react → React)
  const pretty: Record<string, string> = { sql: 'SQL', mysql: 'MySQL', postgresql: 'PostgreSQL', java: 'Java', spring: 'Spring', 'spring boot': 'Spring Boot', python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', react: 'React', vue: 'Vue', docker: 'Docker', kubernetes: 'Kubernetes', aws: 'AWS', linux: 'Linux', git: 'Git', github: 'GitHub', tcp: 'TCP', udp: 'UDP', flutter: 'Flutter', kotlin: 'Kotlin', swift: 'Swift', pytorch: 'PyTorch', tensorflow: 'TensorFlow', django: 'Django', fastapi: 'FastAPI', flask: 'Flask', jpa: 'JPA', html: 'HTML', css: 'CSS', 'c++': 'C++', toeic: 'TOEIC', opic: 'OPIc', sqld: 'SQLD', adsp: 'ADsP', ccna: 'CCNA', jira: 'Jira', gcp: 'GCP', azure: 'Azure', 'ci/cd': 'CI/CD', llm: 'LLM', pandas: 'pandas', copilot: 'Copilot', cursor: 'Cursor', claude: 'Claude', 'claude code': 'Claude Code', chatgpt: 'ChatGPT', gpt: 'GPT', gemini: 'Gemini', codex: 'Codex' };
  return [...out].map((s) => pretty[s] ?? s);
}

/**
 * 역량 갈래 6개 (2026-12): 역량 지도를 육각형 그래프로 줄이고, 경험 카드의 역량 칩을 갈래별 같은 색으로 칠한다.
 * 신입 기술 면접에서 기본기로 묻는 것(네트워크·OS·DB·보안)을 따로 묶었다.
 */
export type CompetencyGroupKey = 'dev' | 'data' | 'cs' | 'infra' | 'collab' | 'solve';
export const COMPETENCY_GROUPS: { key: CompetencyGroupKey; name: string; nameEn: string }[] = [
  { key: 'dev', name: '개발 언어·웹·앱', nameEn: 'Languages, web & apps' },
  { key: 'data', name: '데이터·AI', nameEn: 'Data & AI' },
  { key: 'cs', name: 'CS 기본기', nameEn: 'CS fundamentals' },
  { key: 'infra', name: '배포·협업 도구', nameEn: 'Deploy & tools' },
  { key: 'collab', name: '소통·협업', nameEn: 'Communication & teamwork' },
  { key: 'solve', name: '문제해결·자기주도', nameEn: 'Problem solving & ownership' },
];
const GROUP_OF: Record<string, CompetencyGroupKey> = {
  java: 'dev', python: 'dev', javascript: 'dev', c_cpp: 'dev', mobile: 'dev',
  sql: 'data', ai_data: 'data', ai_tools: 'data', numeracy: 'data',
  linux_network: 'cs', security: 'cs', certificate_it: 'cs', technology: 'cs', information: 'cs',
  cloud: 'infra', git: 'infra',
  communication: 'collab', interpersonal: 'collab', organization: 'collab', english: 'collab',
  problem_solving: 'solve', self_development: 'solve', resource_management: 'solve', ethics: 'solve',
};
/** 기본 역량은 표로, 공고에서 새로 생긴 역량은 종류로 (직무 → 개발, 공통 → 문제해결) */
export const competencyGroup = (id: string, kind: 'common' | 'job'): CompetencyGroupKey => GROUP_OF[id] ?? (kind === 'job' ? 'dev' : 'solve');

/** 갈래 점수: 따질 역량(counted) 중 내 경험이 있는(have) 비율. 따질 역량이 없으면 pct는 null */
export function groupScores(nodes: { id: string; kind: 'common' | 'job'; have: boolean; counted: boolean }[]) {
  const out = {} as Record<CompetencyGroupKey, { have: number; total: number; pct: number | null }>;
  for (const g of COMPETENCY_GROUPS) out[g.key] = { have: 0, total: 0, pct: null };
  for (const n of nodes) {
    if (!n.counted) continue;
    const s = out[competencyGroup(n.id, n.kind)];
    s.total += 1;
    if (n.have) s.have += 1;
  }
  for (const g of COMPETENCY_GROUPS) { const s = out[g.key]; s.pct = s.total ? Math.round((s.have / s.total) * 100) : null; }
  return out;
}
