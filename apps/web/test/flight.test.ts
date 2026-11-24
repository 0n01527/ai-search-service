import { FLIGHT, Flight } from '../src/features/universe/scene/flight';

const close = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 4));

describe('1인칭 비행 계산 (FR-25)', () => {
  it('지금 카메라 방향을 이어받는다 (-Z를 보면 yaw 0, 위를 보면 pitch +)', () => {
    const f = Flight.from([0, 0, 100], [0, 0, 0]);
    close([f.yaw, f.pitch], [0, 0]);
    close(f.forward(), [0, 0, -1]);
    const g = Flight.from([0, 0, 0], [10, 0, 0]);
    close(g.forward(), [1, 0, 0]);
    expect(Flight.from([0, 0, 0], [0, 100, 0.001]).pitch).toBeCloseTo(FLIGHT.maxPitch, 4);
  });
  it('W는 보는 방향으로, A·D는 옆으로, Space·C는 위아래로. 속도 × 시간만큼', () => {
    const f = Flight.from([0, 0, 0], [0, 0, -1]);
    f.level = 1; // 14/s
    f.key('KeyW', true);
    close(f.step([0, 0, 0], 0.1), [0, 0, -1.4]);
    f.key('KeyW', false); f.key('KeyD', true);
    close(f.step([0, 0, 0], 0.1), [1.4, 0, 0]);
    f.key('KeyD', false); f.key('Space', true);
    close(f.step([0, 0, 0], 0.1), [0, 1.4, 0]);
    f.key('Space', false);
    expect(f.step([1, 2, 3], 1)).toEqual([1, 2, 3]);
  });
  it('대각선도 같은 빠르기, Shift는 3배, 멈칫한 긴 프레임은 0.1초로 자른다', () => {
    const f = Flight.from([0, 0, 0], [0, 0, -1]);
    f.level = 0; // 6/s
    f.key('KeyW', true); f.key('KeyD', true);
    expect(Math.hypot(...f.step([0, 0, 0], 1))).toBeCloseTo(0.6, 4); // 1초 → 0.1초로 잘림
    f.key('ShiftLeft', true);
    expect(Math.hypot(...f.step([0, 0, 0], 0.05))).toBeCloseTo(0.9, 4);
  });
  it('마우스로 둘러보기: 오른쪽으로 밀면 오른쪽을 보고, 위아래는 ±85°에서 멈춘다', () => {
    const f = Flight.from([0, 0, 0], [0, 0, -1]);
    f.look(Math.PI / 2 / FLIGHT.sensitivity, 0);
    close(f.forward(), [1, 0, 0]);
    f.look(0, -100000);
    expect(f.pitch).toBeCloseTo(FLIGHT.maxPitch, 6);
  });
  it('속도 단계는 1~5 사이, 창을 벗어나면 키를 놓는다, 우주 밖으로 너무 멀리 못 간다', () => {
    const f = new Flight();
    f.level = 4; f.faster(1); expect(f.level).toBe(4);
    f.level = 0; f.key('BracketLeft', true); expect(f.level).toBe(0);
    f.key('Equal', true); expect(f.level).toBe(1);
    expect(f.key('KeyZ', true)).toBe(false);
    f.key('KeyW', true); f.release(); expect(f.moving).toBe(false);
    f.key('KeyW', true); f.level = 4;
    const far = f.step([0, 0, -FLIGHT.bound + 1], 0.1);
    expect(Math.hypot(...far)).toBeCloseTo(FLIGHT.bound, 4);
    close(f.aim([0, 0, 0], 30), [0, 0, -30]);
  });
});
