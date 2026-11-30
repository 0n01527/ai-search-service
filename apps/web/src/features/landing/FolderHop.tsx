import { FormattedMessage } from 'react-intl';
import upload from '../../ui/mascot/dokuri-upload.webp';
import './landing.css';

/** 로그인 직후 1.5초: 자료를 안은 도큐리가 노란 자료 폴더로 폴짝 뛰어든다. 무슨 일인지는 아래 글로 알린다 */
export const HOP_MS = 1500;

export function FolderHop() {
  return (
    <div className="hop-overlay" role="status">
      <div className="hop-stage">
        <svg className="hop-folder-back" viewBox="0 0 200 120" preserveAspectRatio="none" aria-hidden="true">
          <path d="M4 18c0-6 4-10 10-10h50l12 12h110c6 0 10 4 10 10v80c0 6-4 10-10 10H14c-6 0-10-4-10-10z" fill="#E7A92A" stroke="#3B2414" strokeWidth="4" strokeLinejoin="round" />
          <rect x="22" y="22" width="150" height="40" rx="4" fill="#FFF8EC" stroke="#3B2414" strokeWidth="3" />
        </svg>
        <span className="hop-dk" aria-hidden="true"><img src={upload} alt="" /></span>
        <svg className="hop-folder-front" viewBox="0 0 200 90" preserveAspectRatio="none" aria-hidden="true">
          <path d="M2 14c0-6 4-10 10-10h176c6 0 10 4 10 10l-8 66c-1 5-5 8-10 8H20c-5 0-9-3-10-8z" fill="#FFD43B" stroke="#3B2414" strokeWidth="4" strokeLinejoin="round" />
          <path d="M70 40h60" stroke="#3B2414" strokeWidth="5" strokeLinecap="round" />
        </svg>
        <p className="hop-caption"><FormattedMessage id="landing.entering" /></p>
      </div>
    </div>
  );
}
