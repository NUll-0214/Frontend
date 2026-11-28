// 세션이 시작될 때(다시 이을 때, 대화를 줄인 뒤에도) 돈다: 깃 훅을 켠다.
import { enableGitHooks } from "./git-hooks.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const lines = [];

const hooks = enableGitHooks(root);
if (hooks) lines.push(`깃 훅을 켰다(${hooks}): 커밋 문장 검사, main에 올리기 전 검사.`);
lines.push("다른 저장소(백엔드·문서)는 고치지 않는다. 필요한 것은 사용자에게 보여 준 뒤 이슈로 남긴다.");

process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: lines.join("\n") } }));
