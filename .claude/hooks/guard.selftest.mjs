// guard.mjs가 막을 것은 막고, 평소 하는 일은 그대로 두는지 본다. 실행: node .claude/hooks/guard.selftest.mjs
import { judgeBash, judgeEdit } from "./guard.mjs";

const ROOT = "/work/Frontend";
/** [기대(deny|ask|pass), 명령] */
const BASH = [
  // 평소 하는 일은 지나간다
  ["pass", "pnpm typecheck && pnpm test --run && pnpm build"],
  ["pass", "pnpm install"],
  ["pass", "git pull --rebase origin main && git push"],
  ["pass", "rm -rf dist node_modules/.vite"],
  ["pass", "rm -rf dist && ls src"],
  ["pass", "gh issue list -R hackathon-202611-ai-kookjin-team/Backend --state open"],
  ["pass", "gh issue view 2 -R hackathon-202611-ai-kookjin-team/Frontend"],
  ["pass", "gh issue close 2 -R hackathon-202611-ai-kookjin-team/Frontend"],
  ["pass", "curl -s -m 8 http://100.104.217.76:8100/api/health"],
  ["pass", "git -C /tmp/x/Backend log --oneline | head"],
  ["pass", "cd ../Backend && uv run pytest -q"],
  ["pass", "git add docs-notes.md && git commit -m \"docs: 메모\""],
  ["pass", "gh issue list -R hackathon-202611-ai-kookjin-team/Backend-old"],
  ["pass", "git commit -q -F - <<'EOF'\ndocs: 규칙 설명\n\n- git push --force 와 tailscale funnel 을 막는다고 적음\n- cd ../Backend && git commit 도 막음\nEOF\ngit push"],
  ["pass", "git commit -m \"docs: git push --force 금지 설명\""],
  // 되돌릴 수 없는 것
  ["deny", "git push --force origin main"],
  ["deny", "git push -f"],
  ["deny", "git push origin +main"],
  ["deny", "git push --force-with-lease"],
  ["deny", "git push origin :main"],
  ["ask", "git push origin --delete docs/old-guide"],
  ["deny", "git commit --no-verify -m \"x\""],
  ["deny", "git commit -n -m \"x\""],
  ["deny", "git push --no-verify"],
  ["ask", "git reset --hard origin/main"],
  ["ask", "git clean -fd"],
  ["ask", "git checkout -- ."],
  ["ask", "git config core.hooksPath /dev/null"],
  ["deny", "rm -rf ~"],
  ["deny", "cd /tmp && rm -fr .git"],
  // 다른 저장소도 고칠 수 있다(해커톤). 강제 푸시처럼 되돌릴 수 없는 것만 막힌다
  ["pass", "cd ../Backend && git add -A && git commit -m \"fix\""],
  ["pass", "git -C /home/u/Backend push"],
  ["deny", "git -C /home/u/Backend push --force"],
  ["pass", "git -C \"/home/u/docs\" commit -am x"],
  ["pass", "cd ../.github && git add -A"],
  ["pass", "gh issue create -R hackathon-202611-ai-kookjin-team/Backend --title \"요청\" --body \"내용\""],
  ["pass", "gh issue comment 3 -R hackathon-202611-ai-kookjin-team/backend --body \"확인했어요\""],
  ["pass", "gh pr create -R hackathon-202611-ai-kookjin-team/Backend --title x --body y"],
  ["pass", "gh issue close 3 -R hackathon-202611-ai-kookjin-team/Backend"],
  ["pass", "gh issue edit 1 -R hackathon-202611-ai-kookjin-team/.github --title x"],
  ["pass", "gh api -X PATCH repos/hackathon-202611-ai-kookjin-team/docs/issues/1 -f state=closed"],
  ["deny", "gh repo edit hackathon-202611-ai-kookjin-team/Frontend --visibility public"],
  // 돈·팀 데이터
  ["ask", "curl -s -X POST http://100.104.217.76:8100/api/demo/seed"],
  ["ask", "curl -s http://127.0.0.1:8000/api/assignments -d '{\"title\":\"x\"}'"],
  ["ask", "curl -F file=@a.pdf http://localhost:5173/api/sessions"],
  // 바깥으로 여는 것, 새로 들이는 것
  ["deny", "tailscale funnel 5173"],
  ["ask", "tailscale serve --bg 5173"],
  ["ask", "pnpm add zod"],
  ["ask", "npx some-tool"],
];
/** [기대, 경로] */
const EDIT = [
  ["pass", `${ROOT}/src/domain/types.ts`],
  ["pass", `${ROOT}/README.md`],
  ["pass", `${ROOT}/.env.example`],
  ["pass", "/tmp/scratch/note.md"],
  ["pass", "/tmp/scratch/docs/note.md"],
  ["pass", `${ROOT}/docs/guide.md`],
  ["ask", `${ROOT}/.claude/settings.json`],
  ["ask", `${ROOT}/.claude/hooks/guard.mjs`],
  ["ask", `${ROOT}/.githooks/pre-push`],
  ["ask", `${ROOT}/CLAUDE.md`],
  ["ask", `${ROOT}/.env.local`],
  ["ask", `${ROOT}/package.json`],
  ["pass", "/work/Backend/app/main.py"],
  ["pass", "/work/docs/CLAUDE.md"],
  ["pass", "/work/.github/profile/README.md"],
];

let failed = 0;
const check = (kind, want, input, got) => {
  const have = got?.decision ?? "pass";
  if (have !== want) {
    failed++;
    console.log(`틀림 [${kind}] 기대 ${want}, 실제 ${have}: ${input.split("\n")[0]}`);
  }
};
for (const [want, cmd] of BASH) check("명령", want, cmd, judgeBash(cmd));
for (const [want, file] of EDIT) check("파일", want, file, judgeEdit(file, ROOT));
console.log(failed === 0 ? `통과: 명령 ${BASH.length}개, 파일 ${EDIT.length}개` : `실패 ${failed}개`);
process.exit(failed === 0 ? 0 : 1);
