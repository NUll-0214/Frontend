// 작업 세션이 도구를 쓰기 직전에 돈다(PreToolUse: Bash, Edit, Write, NotebookEdit).
// 막을 것은 막고(deny), 사람이 정할 것은 묻게 한다(ask). 아무것도 출력하지 않으면 그대로 지나간다.
// 규칙의 뜻은 CLAUDE.md "작업 규칙"에 있다.
// 문자열 검사라 완벽하지 않다. 실수를 막는 장치이지 속이려는 것을 막는 장치가 아니다.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// 다른 저장소: choiheesonghwang/Backend·docs·.github. 이름이 흔한 낱말이라 넓게 찾지 않는다.
// - gh 명령: "조직/저장소" 꼴만 본다(대소문자 무시, GitHub이 그렇게 받는다).
// - 경로(cd·git -C 뒤): 폴더 이름이 정확히 Backend·docs·.github인 것만 본다.
// - 파일 고치기: 이 저장소와 같은 폴더에 나란히 있는 저장소만 본다(judgeEdit).
const OTHER_NAMES = ["Backend", "docs", ".github"];
const OTHER_REPO = /\bchoiheesonghwang\/(?:Backend|docs|\.github)(?![\w.-])/i;
const IN_OTHER_REPO = /(?:\bcd\s+|\s-C\s+|--git-dir[= ]|--work-tree[= ])["']?(?:\S*\/)?(?:Backend|docs|\.github)(?=[\/"'\s;&|)]|$)/;
const GIT_WRITE = /\bgit\b.*\s(commit|push|add|apply|am|merge|rebase|reset|restore|checkout|switch|stash|cherry-pick|revert|rm|mv|tag)\b/;
const RM_TARGETS = /^(\/|~|\$HOME|\.\.?|\.git|src|\.claude|\.githooks)\/?$/;
const OTHER_REPO_MSG = "다른 저장소(백엔드·문서)는 고치지 않는다. 필요한 것은 그 저장소에 이슈로 남긴다.";

/** 명령이 아닌 글(heredoc 본문, 커밋·이슈 문장)은 검사에서 뺀다. */
export function stripText(command) {
  return command
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n[ \t]*\2(?=\n|$|\))/g, "<<TEXT")
    .replace(/(\s(?:-m|--message|--body|-b|--title|-t)[= ])\s*(?:"(?:[^"\\]|\\.)*"|'[^']*')/g, "$1TEXT");
}

/** @returns {{decision: "deny" | "ask", reason: string} | null} */
export function judgeBash(command) {
  const whole = stripText(command);
  const parts = whole.split(/\|\||&&|[|;&\n]/).map((s) => s.trim());
  const cdOther = IN_OTHER_REPO.test(whole);
  let worst = null;
  const hit = (v) => {
    if (v && (!worst || (v.decision === "deny" && worst.decision === "ask"))) worst = v;
  };

  for (const c of parts) {
    // ── 되돌릴 수 없는 것 ──
    if (/\bgit\b.*\spush\b/.test(c)) {
      if (/\s(--force(-with-lease)?(=\S+)?|-f|--mirror)(\s|$)/.test(c) || /\spush\b.*\s\+\S/.test(c))
        hit(deny("이미 올라간 커밋을 덮어쓰지 않는다. 고칠 것은 새 커밋으로 올린다."));
      else if (/\s(--delete|-d)(\s|$)/.test(c) || /\spush\b.*\s:\S/.test(c))
        hit(/\bmain\b/.test(c) ? deny("main 브랜치는 지우지 않는다.") : ask("원격 브랜치를 지운다."));
    }
    if (/\bgit\b.*\s--no-verify\b/.test(c) || /\bgit\b.*\scommit\b.*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/.test(c))
      hit(deny("커밋·푸시 검사를 건너뛰지 않는다(--no-verify). 검사가 틀렸으면 사용자에게 말한다."));
    if (/\bgit\b.*\sconfig\b.*core\.hooksPath/.test(c)) hit(ask("깃 훅 경로를 바꾼다(검사가 꺼질 수 있다)."));
    if (/\bgit\b.*\sreset\s+--hard\b/.test(c) || /\bgit\b.*\sclean\b.*\s-[a-zA-Z]*f/.test(c) || /\bgit\b.*\s(checkout|restore)\s+(--\s+)?\.(\s|$)/.test(c))
      hit(ask("커밋하지 않은 작업을 지운다. 사용자가 하던 것일 수 있다."));
    if (/\bgit\b.*\sbranch\b.*\s-D\b/.test(c)) hit(ask("브랜치를 지운다."));
    const rm = c.match(/^(?:sudo\s+)?rm\s+(.*)$/);
    if (rm) {
      const args = rm[1].split(/\s+/);
      const recursive = args.some((a) => /^-[a-zA-Z]*[rR]/.test(a) || a === "--recursive");
      if (recursive && args.some((a) => RM_TARGETS.test(a.replace(/^["']|["']$/g, "")))) hit(deny("저장소·홈 폴더를 통째로 지우지 않는다."));
    }

    // ── 다른 저장소: 고치지 않고 이슈로 ──
    if (GIT_WRITE.test(c) && (cdOther || IN_OTHER_REPO.test(` ${c}`))) hit(deny(OTHER_REPO_MSG));
    if (/\bgh\b/.test(c) && OTHER_REPO.test(c)) {
      if (/\bgh\s+issue\s+(create|comment)\b/.test(c)) hit(ask("다른 저장소에 이슈·댓글을 올린다. 팀원에게 바로 보인다: 사용자에게 내용을 보여 주고 올린다."));
      else if (/\bgh\s+(pr\s+(create|merge|close|edit|comment|review|ready|reopen)|issue\s+(close|edit|delete|reopen|lock|transfer|pin)|repo\s+(edit|delete|rename|archive)|release|workflow\s+run|secret|variable)\b/.test(c))
        hit(deny(OTHER_REPO_MSG));
      else if (/\bgh\s+api\b/.test(c) && /\s(-X|--method)\s*(POST|PUT|PATCH|DELETE)\b|\s(-f|-F|--field|--raw-field|--input)[\s=]/i.test(c)) hit(deny(OTHER_REPO_MSG));
    }
    if (/\bgh\s+repo\s+(delete|archive|rename)\b/.test(c) || /\bgh\s+repo\s+edit\b.*--visibility/.test(c)) hit(deny("저장소를 지우거나 공개 범위를 바꾸지 않는다."));
    if (/\bgh\s+api\b.*\s(-X|--method)\s*DELETE\b/i.test(c)) hit(ask("GitHub에서 무언가를 지운다."));

    // ── 돈이 들거나 팀 데이터가 바뀌는 것 ──
    if (/\b(curl|wget|xh|http)\b/.test(c) && /\/api\//.test(c) && /\s(-X|--request)\s*(POST|PUT|PATCH|DELETE)\b|\s(-d|--data[a-z-]*|-F|--form[a-z-]*|-T|--upload-file|--post-data|--post-file|--json)[\s=]/i.test(c))
      hit(ask("백엔드에 쓰는 요청이다. 공유 백엔드는 실제 AI라 돈이 들고 팀 데이터가 바뀐다."));

    // ── 바깥으로 여는 것, 새로 들이는 것 ──
    if (/\btailscale\s+funnel\b/.test(c)) hit(deny("이 PC를 인터넷에 열지 않는다(funnel)."));
    if (/\btailscale\s+serve\b/.test(c)) hit(ask("이 PC의 포트를 테일스케일 망에 연다."));
    if (/\b(pnpm|npm|yarn|bun)\s+(add|remove|rm|uninstall|update|up|upgrade|dlx|create)\b/.test(c) || /\bnpm\s+(install|i)\s+[^-\s]/.test(c) || /^(npx|bunx)\s/.test(c))
      hit(ask("패키지를 더하거나 빼거나, 받아서 바로 실행한다."));
  }
  return worst;
}

/** @returns {{decision: "deny" | "ask", reason: string} | null} */
export function judgeEdit(filePath, root) {
  const abs = path.resolve(filePath);
  const rel = path.relative(root, abs);
  const inside = rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  if (!inside) {
    const sibling = path.relative(path.dirname(path.resolve(root)), abs).split(path.sep);
    return sibling[0] !== ".." && OTHER_NAMES.includes(sibling[0] ?? "") ? deny(OTHER_REPO_MSG) : null;
  }
  const p = rel.split(path.sep).join("/");
  if (/^(\.claude\/(settings(\.local)?\.json|hooks\/)|\.githooks\/)/.test(p)) return ask("작업 세션을 붙잡는 설정(하네스)을 바꾼다.");
  if (/^(CLAUDE|AGENTS)\.md$/.test(p)) return ask("작업 지침을 바꾼다. 바꾸지 않는 원칙 8개는 docs 저장소의 CLAUDE.md가 원본이다.");
  if (/^\.env(\..+)?$/.test(p) && p !== ".env.example") return ask("이 PC의 환경 변수 파일을 바꾼다.");
  if (/^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(p)) return ask("패키지 구성을 바꾼다.");
  return null;
}

function deny(reason) {
  return { decision: "deny", reason };
}
function ask(reason) {
  return { decision: "ask", reason };
}

// 훅으로 불렸을 때만 표준 입력을 읽는다(테스트에서 가져다 쓸 때는 돌지 않는다).
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let verdict = null;
  try {
    const input = JSON.parse(readFileSync(0, "utf8"));
    const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    const t = input.tool_input ?? {};
    const file = t.file_path ?? t.notebook_path;
    if (input.tool_name === "Bash" && typeof t.command === "string") verdict = judgeBash(t.command);
    else if (typeof file === "string") verdict = judgeEdit(path.resolve(input.cwd || root, file), root);
  } catch {
    verdict = null; // 읽지 못하면 막지 않는다(세션이 통째로 멈추는 것보다 낫다)
  }
  if (verdict)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: verdict.decision, permissionDecisionReason: `[하네스] ${verdict.reason}` },
      }),
    );
}
