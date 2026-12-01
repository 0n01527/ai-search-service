/**
 * GitHub 포트폴리오 분석 (2026-12): 개발 신입 서류는 GitHub 링크를 같이 보고, 면접관은 README로 무엇을 왜 만들었는지,
 * 커밋으로 꾸준함과 협업 습관을, 테스트·CI로 마무리 습관을 본다. 여기서는 규칙으로 점검만 한다 (점수는 참고용).
 */
import type { Locale } from '../domain/types';
import type { GithubRepoDetail } from '../ports/io';
import type { Requirement } from './types';
import { JOB_SEEDS, findSkills, tagCompetencies } from './competencies';

const TECH = new Set(JOB_SEEDS.map((x) => x.key));
/** 기술 역량만 (기본 사전의 직무 역량, 공고에서 새로 생긴 기술 job_*) */
const isTech = (k: string) => TECH.has(k) || k.startsWith('job_');

export type RepoCheckId = 'readme' | 'run' | 'stack' | 'visual' | 'story' | 'tests' | 'ci' | 'commits' | 'messages' | 'recent' | 'description' | 'own';
export interface RepoCheck { id: RepoCheckId; ok: boolean; detail?: string }
export interface RepoAnalysis {
  checks: RepoCheck[];
  /** 통과한 점검 비율 (0~100) */
  score: number;
  /** 이 저장소가 보여 주는 역량 (사전 키) */
  competencies: string[];
  skills: string[];
  languages: { name: string; pct: number }[];
}

const has = (t: string, re: RegExp) => re.test(t);
const VAGUE = /^(update|updated|fix|fixed|commit|first commit|initial commit|init|wip|test|수정|업데이트|커밋|ㅇ+|\.+|[a-z]?)$/iu;

export function analyzeRepo(r: GithubRepoDetail, now: number): RepoAnalysis {
  const readme = r.readme ?? '';
  const files = r.files.map((f) => f.toLowerCase());
  const msgs = r.commits.map((c) => c.message.split('\n')[0]!.trim());
  const vague = msgs.filter((m) => m.length < 6 || VAGUE.test(m)).length;
  const pushed = Date.parse(r.pushedAt);
  const langTotal = Object.values(r.languages).reduce((a, b) => a + b, 0);
  const text = [r.description, readme, r.topics.join(' '), Object.keys(r.languages).join(' ')].join('\n');
  const checks: RepoCheck[] = [
    { id: 'readme', ok: readme.replace(/\s+/gu, '').length >= 200, detail: String(readme.length) },
    { id: 'run', ok: has(readme, /(실행|설치|시작하기|사용법|install|getting started|usage|how to run|npm (run|start|i)|docker( compose)? (up|run)|pip install|gradle|\.\/gradlew)/iu) },
    { id: 'stack', ok: has(readme, /(기술\s*스택|사용\s*기술|tech\s*stack|built\s*with|stack)/iu) || findSkills(readme).length >= 2 },
    { id: 'visual', ok: has(readme, /(!\[[^\]]*\]\(|<img\s|\.gif|\.png|\.jpe?g|youtu\.?be|데모|시연|demo)/iu) || !!r.homepage },
    { id: 'story', ok: has(readme, /(트러블\s*슈팅|문제\s*해결|해결\s*과정|어려웠|배운\s*점|회고|개선|troubleshoot|challenge|lesson|learned|problem)/iu) },
    { id: 'tests', ok: files.some((f) => /(^|\/)(tests?|__tests__|spec|src\/test)(\/|$)|\.(test|spec)\.[a-z]+$|^pytest\.ini$|^jest\.config|^vitest\.config/u.test(f)) },
    { id: 'ci', ok: files.some((f) => f.startsWith('.github/workflows/')) },
    { id: 'commits', ok: r.commits.length >= 10, detail: String(r.commits.length) },
    { id: 'messages', ok: msgs.length > 0 && vague / msgs.length < 0.4, detail: msgs.length ? `${Math.round((vague / msgs.length) * 100)}` : '0' },
    { id: 'recent', ok: Number.isFinite(pushed) && now - pushed < 180 * 86_400_000 },
    { id: 'description', ok: r.description.trim().length > 0 },
    { id: 'own', ok: !r.fork },
  ];
  return {
    checks,
    score: Math.round((checks.filter((c) => c.ok).length / checks.length) * 100),
    competencies: tagCompetencies(text),
    skills: [...new Set([...Object.keys(r.languages), ...findSkills(text)])].slice(0, 12),
    languages: Object.entries(r.languages).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, pct: langTotal ? Math.round((n / langTotal) * 100) : 0 })),
  };
}

/** 공고 요구와 비교: 이 저장소로 보여 줄 수 있는 요구 / 안 보이는 요구 */
export function repoVsPosting(a: Pick<RepoAnalysis, 'competencies'>, reqs: Pick<Requirement, 'id' | 'text' | 'competencyId' | 'kind'>[]) {
  const mine = new Set(a.competencies);
  const keyOf = (r: Pick<Requirement, 'text' | 'competencyId'>) => [r.competencyId, ...tagCompetencies(r.text)].filter((k): k is string => !!k && isTech(k));
  const tech = reqs.filter((r) => keyOf(r).length);
  return {
    shown: tech.filter((r) => keyOf(r).some((k) => mine.has(k))),
    hidden: tech.filter((r) => !keyOf(r).some((k) => mine.has(k))),
  };
}

/** 경험 카드 초안: 설명 → 상황, README의 기능 목록 → 행동. 결과는 내가 채운다 */
export function repoToExperience(r: GithubRepoDetail, a: RepoAnalysis, locale: Locale) {
  const lines = r.readme.split('\n').map((l) => l.trim());
  const bullets = lines.filter((l) => /^([-*+]|\d+\.)\s+\S/u.test(l) && !/!\[|\]\(http/u.test(l)).map((l) => l.replace(/^([-*+]|\d+\.)\s+/u, '').replace(/[*_`#]/gu, '')).filter((l) => l.length > 3).slice(0, 4);
  const first = lines.find((l) => l && !l.startsWith('#') && !l.startsWith('!') && !l.startsWith('<') && !l.startsWith('[') && l.length > 15)?.replace(/[*_`]/gu, '') ?? '';
  return {
    title: r.name,
    period: r.pushedAt.slice(0, 7),
    role: locale === 'en' ? 'Developer (GitHub)' : '개발 (GitHub)',
    star: { s: (r.description || first).slice(0, 400), t: '', a: bullets.join(' / ').slice(0, 600), r: '' },
    skills: a.skills,
    competencyIds: a.competencies,
  };
}
