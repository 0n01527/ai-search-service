# 내 PC에서 할 일

클라우드 작업 공간에서는 Docker 데몬·Claude 로그인·GPU가 없어 못 한 확인. 끝나면 줄을 지운다.

- [ ] 저장소 합치기: 받은 번들로 `merge-dropmyinfo.bat` 실행(또는 `git pull`) → GitHub에 푸시
- [ ] `claude setup-token` → `.env`에 토큰·이메일·비밀번호 → `start.bat` (처음 빌드는 모델 내려받기 때문에 몇 분)
- [ ] 이미지 크기와 메모리: `docker images dropmyinfo`, `docker stats dropmyinfo` (메모리 상한 2GB 안인지)
- [ ] 시연 자료: `python scripts/demo/seed.py http://localhost:8787 <이메일> <비밀번호>` → 공고 3·경험 카드 5
- [ ] Claude 다듬기: 공고 하나를 열고 몇십 초 뒤 갭 분석 옆 표시가 "규칙"에서 "Claude"로 바뀌는지, 면접 질문도. 설정 → 사용량에 "취업" 용도 토큰
- [ ] 실제 채용 사이트 공고 2~3개를 붙여 넣어 요구 항목이 잘 나오는지 (개인 정보가 든 자료는 저장소에 넣지 않는다)
- [ ] 홈의 오늘 할 일, 공고 화면의 맞춤 추천, 대화 연습(꼬리질문·20분 모의)이 실제 서버에서도 시연판과 같게 나오는지
- [ ] 지식 우주 1인칭 비행 50fps (노트북 GPU)
- [ ] 볼륨 백업·되돌리기 한 번 ([operations.md](operations.md) 백업)
