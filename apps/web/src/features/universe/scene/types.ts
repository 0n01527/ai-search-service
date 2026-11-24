/**
 * 지식 우주 그리기 포트 (설계서 10장): Three.js 구현과 2D 캔버스 구현이 같은 약속을 지킨다.
 * 화면(React)은 이 포트만 알고, Three.js는 scene/ 안에만 있다.
 */
export interface SceneStar {
  id: string;
  title: string;
  clusterId: string;
  color: string;
  pos: [number, number, number];
  pos2: [number, number];
  size: number;
  brightness: number;
}
export interface SceneCluster {
  id: string;
  name: string;
  /** 2단계 카테고리면 부모 이름 등 보조 글 */
  sub?: string;
  color: string;
  center: [number, number, number];
  center2: [number, number];
  radius: number;
  count: number;
}
export interface SceneLink { a: string; b: string; score: number }
/** 행성 = 별(자료)의 조각. 누르면 원문의 그 위치로 */
export interface ScenePlanet { id: string; label: string }
export interface SceneData { stars: SceneStar[]; clusters: SceneCluster[]; links: SceneLink[] }

export interface SceneHandlers {
  /** 별 위에 올렸을 때 (null이면 내려감). x·y는 장면 요소 안 좌표 */
  hover?(id: string | null, at: { x: number; y: number }): void;
  /** 별을 눌렀을 때 (빈 곳이면 null) */
  select?(id: string | null): void;
  /** 성단 들어가기 (더블클릭·더블탭) */
  enter?(clusterId: string): void;
  /** 성단 안에서 별을 더블클릭: 별로 들어가 행성(조각)을 본다 */
  enterStar?(starId: string): void;
  /** 행성(조각)을 눌렀을 때. 올렸을 때는 hover가 'chunk:<id>'로 온다 */
  planet?(chunkId: string): void;
  /** 1인칭 비행 상태 (켜짐·꺼짐·속도 단계·포인터 잠금 여부) */
  flight?(s: { on: boolean; level: number; locked: boolean }): void;
}

export interface SceneOptions {
  autoRotate: boolean;
  links: boolean;
  /** 위에서 내려다본 2D 지도 */
  flat: boolean;
  reducedMotion: boolean;
}

export interface SceneRenderer {
  readonly kind: 'webgl' | 'canvas2d' | 'fake';
  mount(host: HTMLElement, labels: HTMLElement, handlers: SceneHandlers): void;
  setData(d: SceneData): void;
  setOptions(o: Partial<SceneOptions>): void;
  /** 카메라 옮기기: 성단·별로, null이면 전체 */
  focus(target: { cluster: string } | { star: string } | null): void;
  /** 이 별들만 또렷하게, 나머지는 흐리게 (null이면 모두) */
  highlight(ids: ReadonlySet<string> | null): void;
  /** 타임라인: 데이터 순서(저장 순서)로 앞에서 n개만 보인다. null이면 모두 */
  reveal(n: number | null): void;
  /** 별 둘레에 행성(조각)을 띄운다. null이면 거둔다 */
  showPlanets(starId: string | null, planets: ScenePlanet[] | null): void;
  resize(): void;
  dispose(): void;
  /** 최근 프레임 속도 (측정용) */
  fps(): number;
  /** 1인칭 비행 켜기·끄기 (Day 56, 3D만). 켜지면 true */
  fly?(on: boolean): boolean;
  /** 별의 화면 위치 (장면 요소 기준, 화면 밖이면 null): E2E·키보드 이동용 */
  screenOf?(id: string): { x: number; y: number } | null;
}

/** WebGL을 쓸 수 있는지 (없으면 2D 캔버스로) */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}
