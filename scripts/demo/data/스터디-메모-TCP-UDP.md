# TCP와 UDP 정리 (시험 대비)

## 연결
- TCP는 3-way handshake(SYN → SYN+ACK → ACK)로 연결을 맺고, 4-way로 끊는다.
- UDP는 연결 없이 바로 보낸다. 그래서 빠르지만 도착을 보장하지 않는다.

## 메시지 경계
- TCP는 바이트 스트림이라 경계가 없다. send 두 번이 recv 한 번에 합쳐져 올 수 있다.
- UDP는 데이터그램 단위라 경계가 지켜진다. sendto 한 번 = recvfrom 한 번.

## 소켓 함수
- 서버(TCP): socket → bind → listen → accept → recv/send → close
- 서버(UDP): socket → bind → recvfrom/sendto → close
- 윈도우는 WSAStartup / WSACleanup, closesocket을 쓴다.

## 자주 틀리는 것
- htons로 포트 바이트 순서를 바꾸지 않으면 다른 포트로 열린다.
- recv가 0을 돌려주면 상대가 연결을 끊은 것이다.
