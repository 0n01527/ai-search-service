import type { ItemDto } from '@dmi/api-contract';

type Kind = ItemDto['kind'];
const EXT: Record<string, Kind> = {
  pdf: 'pdf', hwp: 'hwp', hwpx: 'hwp', doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', ppt: 'ppt', pptx: 'ppt', key: 'ppt', xls: 'xls', xlsx: 'xls', csv: 'xls', tsv: 'xls',
  txt: 'text', md: 'text', markdown: 'text', json: 'text', log: 'text', html: 'text', htm: 'text',
  png: 'img', jpg: 'img', jpeg: 'img', gif: 'img', webp: 'img', bmp: 'img', heic: 'img',
  eml: 'mail', msg: 'mail', mp4: 'video', mov: 'video', webm: 'video',
};
export const extOf = (name: string) => (name.match(/\.([a-z0-9]{1,8})$/iu)?.[1] ?? '').toLowerCase();

export function kindOf(name: string, mime: string): Kind {
  const byExt = EXT[extOf(name)];
  if (byExt) return byExt;
  if (mime.startsWith('image/')) return 'img';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('text/')) return 'text';
  return 'doc';
}

/** 카톡 대화 내보내기(.txt)는 첫 줄로 알아본다 */
export function looksLikeKakao(text: string): boolean {
  return /^(.{0,40}님과 카카오톡 대화|Talk_\d{4}\.|KakaoTalk Chats with )/mu.test(text.slice(0, 300));
}

export const isUrl = (s: string) => /^https?:\/\/[^\s]+$/iu.test(s.trim());
