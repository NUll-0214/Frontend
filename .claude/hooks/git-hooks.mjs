// 이 저장소의 깃 훅(.githooks)을 켠다. 절대 경로로 걸어서 따로 뗀 작업 폴더(worktree)에서 하는 커밋·푸시에도 같은 검사가 돈다.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** @returns {string | null} 새로 켰으면 그 경로, 이미 켜져 있거나 켤 수 없으면 null */
export function enableGitHooks(root) {
  const dir = path.join(root, ".githooks");
  if (!existsSync(dir)) return null;
  try {
    let now = "";
    try {
      now = execFileSync("git", ["-C", root, "config", "--get", "core.hooksPath"], { encoding: "utf8" }).trim();
    } catch {
      now = ""; // 아직 정한 적 없음
    }
    if (now === dir) return null;
    execFileSync("git", ["-C", root, "config", "core.hooksPath", dir]);
    return dir;
  } catch {
    return null; // 깃 저장소가 아니거나 깃이 없으면 그냥 둔다
  }
}

// `pnpm install`의 prepare에서 불린다.
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const on = enableGitHooks(process.cwd());
  if (on) console.log(`깃 훅을 켰어요: ${on}`);
}
