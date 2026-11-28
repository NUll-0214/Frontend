# 넘겨줘 — 프론트엔드 (Frontend)

자리를 옮기는 공무원에게 AI가 발령일까지 매일 몇 개씩 업무 문서를 짚어 묻고, 말로 답한 노하우를 후임자용 인수인계서로 만드는 서비스 **넘겨줘**의 전임자·후임자 화면입니다.

> 지금 들어 있는 코드와 아래 실행·구조 설명은 이전 프로젝트 **설명해봐**에서 가져온 것입니다. 넘겨줘 기능은 Backend `API.md` §8(초안)과 docs의 `design/SPEC.md`를 기준으로 만들고 있습니다.

- 공통 지침·기획서·SPEC: [docs](https://github.com/hackathon-202611-ai-kookjin-team/docs)
- API 서버: [Backend](https://github.com/hackathon-202611-ai-kookjin-team/Backend) (API 계약은 그쪽 `API.md`가 기준)
- 작업 규칙: [`CLAUDE.md`](./CLAUDE.md)

## 실행

두 저장소를 같은 폴더에 나란히 받고, 백엔드를 먼저 띄웁니다.

```bash
git clone https://github.com/hackathon-202611-ai-kookjin-team/Backend.git
git clone https://github.com/hackathon-202611-ai-kookjin-team/Frontend.git

cd Backend
cp .env.example .env
uv sync
uv run uvicorn app.main:app --port 8000 --reload --reload-dir app
```

```bash
cd Frontend
corepack enable pnpm   # 처음 한 번. package.json의 packageManager(pnpm@10.18.3)를 그대로 쓴다
pnpm install
pnpm dev --port 5173
```

http://localhost:5173 을 열고 "시연 데이터 불러오기"를 누릅니다. `/api`는 `http://127.0.0.1:8000`으로 프록시합니다.

공유 백엔드에 붙으려면 `.env.local`에 `VITE_PROXY_TARGET=https://kimjunseong04.tail6f4863.ts.net`을 적고 `pnpm dev`를 다시 켜요(테일스케일에 연결돼 있어야 해요). 예시는 `.env.example`에 있어요.

휴대폰(측면 카메라·휴대폰 응시)으로 열 때는 카메라·마이크가 보안 출처(https 또는 localhost)에서만 켜지므로 https 주소(예: Tailscale `*.ts.net`, `cloudflared tunnel --url http://localhost:5173`)로 엽니다.

## 검사

```bash
pnpm typecheck && pnpm test --run && pnpm build
```

화면을 바꿨으면 PC(1440)와 휴대폰(390) 폭에서 직접 봅니다.

## 구조

```
src/
  domain/          API 계약 타입, 판정 어휘(글자+모양, 색만으로 구분하지 않음)
  services/        포트(인터페이스)와 어댑터 — 화면은 포트만 안다
    api/           ExplainApi(학생·교수·측면 카메라 역할별 인터페이스) / HttpExplainApi
    media/         AudioRecorder·VoiceActivityTracker·FrameSource 포트, 브라우저 어댑터, 말한 구간 측정(순수)
    speech/        KeywordSpotter(말하는 도중 끼어들기용 용어 감지)
    ServicesContext.tsx   조립 루트(의존성 주입)
  features/
    assignments/   대시보드·과제 마법사·미리 보기·질문 검수·반 지도·학생 입장
    exam/          학생 응시. model/examMachine.ts = 순수 상태 머신(테스트 있음)
    paper/         학생이 낸 종이(쪽 그림 + 짚은 곳 상자)
    review/        교수 리포트(한 명씩 판단)
    side-camera/   휴대폰 측면 카메라
    overview/ start/   모든 응시 · 한 명 빠른 시연
  shared/ui        버튼·판정 배지·코드 보기·말풍선·녹음 막대 등 공용 컴포넌트, 디자인 토큰
```

**SOLID 적용**

- 단일 책임: 흐름 결정(`examMachine`), 녹음 한 턴(`useTurnCapture`), 채널 연결(`useExamChannels`), 화면(컴포넌트)을 분리.
- 개방·폐쇄: 새 입력 장치·서버를 붙일 때 어댑터만 추가하고 `ServicesContext`에서 바꿔 끼운다.
- 리스코프: 테스트용 가짜 구현이 같은 포트를 그대로 만족한다.
- 인터페이스 분리: `StudentApi` / `ProfessorApi` / `SideCameraApi`.
- 의존성 역전: 컴포넌트는 `useServices()`로 받은 포트에만 의존한다.
