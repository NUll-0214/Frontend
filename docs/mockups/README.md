# 넘겨줘 화면 시안

설명해봐 화면(`src/shared/styles/global.css`의 색·모양)을 기준으로 그린 시안이에요. 문구는 시연 시드(Backend `sample_data/handover_demo/demo.json`)에서 가져와서 시연 장면과 같아요.

- 폰(390×844, 2배 크기 PNG): 전임자 화면
- 웹(1280 너비, 2배 크기 PNG): 인수인계서·승인·후임자 화면
- 글꼴은 시안에서 Noto Sans KR로 보이지만, 실제로는 지금처럼 SUIT를 써요.
- 업무 순서 바꾸기, 나중에·해당 없음, 다시 묻게 하기는 P1이에요(백엔드 경로가 아직 없음). 시안에는 있지만 P0 이슈에서는 빠져 있어요.

## 폰 · 전임자

| 화면 | 이슈 |
|---|---|
| [1 첫 화면](phone-1-home.png) | #3 |
| [2 시작 설정](phone-2-setup.png) | #4 |
| [3 업무·계획](phone-3-plan.png) | #4 |
| [4 오늘의 질문](phone-4-today.png) | #5 |
| [5 질문 (문서 짚기)](phone-5-question.png) | #2, #5 |
| [6 말로 답하는 중](phone-6-recording.png) | #5 |
| [7 꼬리질문](phone-7-follow-up.png) | #5 |
| [8 오늘 끝](phone-8-day-done.png) | #3, #5 |
| [9 인수인계서 (업무 하나)](phone-9-document.png) | #6 |

## 웹 · 인수인계서 · 후임자

| 화면 | 이슈 |
|---|---|
| [1 전임자 인수인계서](web-1-document.png) | #6 |
| [2 승인 (빈 칸 경고)](web-2-approve.png) | #6 |
| [3 후임자 물어보기 (답 있음)](web-3-successor-answered.png) | #7 |
| [4 후임자 (전임자에게 넘김)](web-4-successor-forwarded.png) | #7 |

웹 1의 "정리 안 됨" 문장과 웹 4의 "답이 생겼어요" 질문은 상태를 보여 주려고 넣은 예시예요(시드에는 없어요).
