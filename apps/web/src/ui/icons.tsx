/** 프로토타입의 선 아이콘 */
const P = { viewBox: '0 0 24 24', 'aria-hidden': true } as const;
export const IconSearch = () => <svg {...P}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
export const IconLibrary = () => <svg {...P}><path d="M4 5h6v14H4zM14 5l5 1-3 13-5-1z" /></svg>;
export const IconUniverse = () => <svg {...P}><circle cx="12" cy="12" r="2.5" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-25 12 12)" /><circle cx="19" cy="6" r="1" /></svg>;
export const IconSettings = () => <svg {...P}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>;
export const IconLogout = () => <svg {...P}><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>;
export const IconPlus = () => <svg {...P}><path d="M12 5v14M5 12h14" /></svg>;
export const BrandMark = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" rx="8" fill="#18212C" /><path d="M15 7v10m0 0-4-4m4 4 4-4" stroke="#D9F45A" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /><path d="M8 19v2.5A1.5 1.5 0 0 0 9.5 23h11a1.5 1.5 0 0 0 1.5-1.5V19" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
);
