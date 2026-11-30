/** 프로토타입의 선 아이콘 */
const P = { viewBox: '0 0 24 24', 'aria-hidden': true } as const;
export const IconSearch = () => <svg {...P}><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>;
export const IconLibrary = () => <svg {...P}><path d="M4 5h6v14H4zM14 5l5 1-3 13-5-1z" /></svg>;
export const IconUniverse = () => <svg {...P}><circle cx="12" cy="12" r="2.5" /><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(-25 12 12)" /><circle cx="19" cy="6" r="1" /></svg>;
export const IconSettings = () => <svg {...P}><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>;
export const IconLogout = () => <svg {...P}><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>;
export const IconPlus = () => <svg {...P}><path d="M12 5v14M5 12h14" /></svg>;
export const BrandMark = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect x="1" y="1" width="28" height="28" rx="8" fill="#FFD43B" stroke="#17152F" strokeWidth="2" /><path d="M15 7v10m0 0-4-4m4 4 4-4" stroke="#17152F" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /><path d="M8 19v2.5A1.5 1.5 0 0 0 9.5 23h11a1.5 1.5 0 0 0 1.5-1.5V19" stroke="#17152F" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
);
export const IconPosting = () => <svg {...P}><rect x="4" y="7" width="16" height="12" rx="2" /><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M4 12h16" /></svg>;
export const IconCard = () => <svg {...P}><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M8 10h8M8 14h5" /></svg>;
export const IconBoard = () => <svg {...P}><rect x="4" y="5" width="4" height="14" rx="1" /><rect x="10" y="5" width="4" height="9" rx="1" /><rect x="16" y="5" width="4" height="11" rx="1" /></svg>;
export const IconMap = () => <svg {...P}><circle cx="12" cy="12" r="2.2" /><circle cx="5.5" cy="7" r="1.6" /><circle cx="18.5" cy="6.5" r="1.6" /><circle cx="17" cy="18" r="1.6" /><path d="m7 8 3.3 2.7M17.2 7.6l-3.5 3M15.9 16.7l-2.4-3" /></svg>;
export const IconPen = () => <svg {...P}><path d="M5 19l1-4L16 5l3 3L9 18zM14 7l3 3" /></svg>;
export const IconChat = () => <svg {...P}><path d="M5 6h14v9H10l-4 3v-3H5z" /><path d="M9 10h6" /></svg>;
