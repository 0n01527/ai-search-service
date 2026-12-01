import { GithubError } from '@dmi/core';
import type { GithubReader, GithubRepoDetail, GithubRepoInfo } from '@dmi/core';

/**
 * 시연판(서버 없음)의 GitHub 자리: 실제 계정을 부르지 않고, 어떤 아이디를 넣어도 예시 저장소 세 개를 돌려준다.
 * 화면에는 "시연판 예시 저장소"라고 같이 보여 준다.
 */
const DAY = 86_400_000;
export function sampleGithub(now: () => number): GithubReader {
  const iso = (daysAgo: number) => new Date(now() - daysAgo * DAY).toISOString();
  const repos = (o: string): GithubRepoDetail[] => [
    {
      name: 'cafe-order', fullName: `${o}/cafe-order`, description: '카페 주문·재고 관리 웹 서비스 (DB 팀 프로젝트)', language: 'Java', stars: 3, fork: false, pushedAt: iso(12), htmlUrl: `https://github.com/${o}/cafe-order`, topics: ['spring-boot', 'mysql'], homepage: null,
      readme: '# 카페 주문 관리\n엑셀로 관리하던 주문을 웹으로 옮긴 4인 팀 프로젝트입니다. 주문 누락을 줄이는 것이 목표였습니다.\n\n## 기술 스택\nJava 17, Spring Boot, MySQL, JPA\n\n## 주요 기능\n- 주문 등록과 조회\n- 재고 자동 차감\n- 일별 매출 통계\n\n## 실행 방법\n```\n./gradlew bootRun\n```\n\n## 맡은 일\n주문 API와 DB 스키마 설계를 맡았습니다.\n\n## 트러블슈팅\n주문 조회가 3초 걸리던 문제를 주문 날짜 인덱스로 0.4초까지 줄였습니다.',
      languages: { Java: 48_000, HTML: 6_000, CSS: 2_000 },
      commits: Array.from({ length: 34 }, (_, i) => ({ message: i % 9 === 0 ? 'fix' : ['주문 조회 API 추가', '재고 차감 트랜잭션 처리', '주문 날짜 인덱스 추가', '매출 통계 쿼리 개선'][i % 4]!, date: iso(12 + i) })),
      files: ['README.md', 'build.gradle', 'src', 'src/main', 'src/test'],
    },
    {
      name: 'socket-chat', fullName: `${o}/socket-chat`, description: '', language: 'C', stars: 0, fork: false, pushedAt: iso(70), htmlUrl: `https://github.com/${o}/socket-chat`, topics: [], homepage: null,
      readme: '# socket-chat\nselect로 여러 클라이언트를 받는 TCP 채팅 서버 과제\n\n- gcc server.c -o server\n',
      languages: { C: 12_000, Makefile: 300 },
      commits: [{ message: 'update', date: iso(70) }, { message: 'update', date: iso(71) }, { message: 'select 다중 접속', date: iso(72) }, { message: 'first commit', date: iso(73) }],
      files: ['README.md', 'server.c', 'client.c', 'Makefile'],
    },
    {
      name: 'awesome-algorithms', fullName: `${o}/awesome-algorithms`, description: '알고리즘 자료 모음 (포크)', language: 'Markdown', stars: 0, fork: true, pushedAt: iso(400), htmlUrl: `https://github.com/${o}/awesome-algorithms`, topics: [], homepage: null,
      readme: '# Awesome Algorithms', languages: {}, commits: [{ message: 'Initial commit', date: iso(400) }], files: ['README.md'],
    },
  ];
  return {
    async repos(login) {
      return repos(login).map((r): GithubRepoInfo => ({ name: r.name, fullName: r.fullName, description: r.description, language: r.language, stars: r.stars, fork: r.fork, pushedAt: r.pushedAt, htmlUrl: r.htmlUrl, topics: r.topics, homepage: r.homepage }));
    },
    async repo(owner, name) {
      const r = repos(owner).find((x) => x.name === name);
      if (!r) throw new GithubError('github_not_found');
      return r;
    },
  };
}
