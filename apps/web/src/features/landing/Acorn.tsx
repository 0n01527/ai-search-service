/** 도토리 그림 (꾸밈). 첫 화면 버튼과 로고에 쓴다 */
export function Acorn({ size = 64 }: { size?: number }) {
  return (
    <svg className="acorn-svg" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="acorn-nut" cx="35%" cy="35%" r="75%"><stop offset="0" stopColor="#FFD9A6" /><stop offset=".55" stopColor="#E0954A" /><stop offset="1" stopColor="#A8602A" /></radialGradient>
        <radialGradient id="acorn-cap" cx="35%" cy="30%" r="80%"><stop offset="0" stopColor="#B4774A" /><stop offset=".6" stopColor="#8A5228" /><stop offset="1" stopColor="#5E3418" /></radialGradient>
      </defs>
      <path d="M32 6c1-3 4-4 6-3" stroke="#5A3418" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M14 30c0 14 8 28 18 28s18-14 18-28z" fill="url(#acorn-nut)" stroke="#4A2A12" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M21 34c1 9 5 17 10 20" stroke="#F6C68A" strokeWidth="4" fill="none" strokeLinecap="round" opacity=".85" />
      <path d="M8 28c0-11 11-19 24-19s24 8 24 19c0 3-2 5-5 5H13c-3 0-5-2-5-5z" fill="url(#acorn-cap)" stroke="#4A2A12" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M15 21l6 6m2-12l8 8m3-9l7 7m3-1l4 4M16 27l5-5m3 5l8-8m3 8l7-7m3 6l4-4" stroke="#6B3C1A" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
