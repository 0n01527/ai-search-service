/** 움직임 줄이기를 켰거나 알 수 없으면(테스트) 움직이지 않는다 */
export const reducedMotion = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches;
