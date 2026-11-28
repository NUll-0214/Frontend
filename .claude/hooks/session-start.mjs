// 세션이 시작될 때(다시 이을 때, 대화를 줄인 뒤에도) 돈다: 깃 훅을 켠다.
import { enableGitHooks } from "./git-hooks.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const lines = [];

const hooks = enableGitHooks(root);
if (hooks) lines.push(`깃 훅을 켰다(${hooks}): 커밋 문장 검사, main에 올리기 전 검사.`);
lines.push("해커톤 동안 누구나 Frontend·Backend·docs 어디든 고친다. API를 바꾸면 Backend API.md → 백엔드 → 프론트 types.ts까지 한 번에 고친다.");

process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: lines.join("\n") } }));
