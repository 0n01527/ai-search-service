/**
 * 안드로이드 공유(Web Share Target)는 보통 서비스 워커가 받는다. 워커가 아직 설치되지 않았으면(처음 공유) 여기로 온다:
 * 본문은 받지 않고(개인 파일을 서버에 두지 않는다) 화면으로 돌려보내 다시 공유해 달라고 한다.
 */
export function shareTargetFallback(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.pathname !== '/share-target') return null;
  return new Response(null, { status: 303, headers: { location: '/share?error=nosw', 'cache-control': 'no-store' } });
}
