// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다. 한쪽이 죽어도 다른 쪽은 유지한다.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { ensureInstalled } from "./install.mjs";

if (!ensureInstalled()) process.exit(1);

mkdirSync("dist", { recursive: true });
const procs = [];
const run = (cmd, args) => { const p = spawn(cmd, args, { stdio: "inherit" }); procs.push(p); return p; };
run(process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"]);
run(process.execPath, ["scripts/db-init.mjs"]).on("exit", code => {
  if (code) console.error(`db-init exited ${code}; starting the API anyway`);
  run(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", "8787"]);
});
// 자동 문자: 켜져 있는 동안 1분마다 서버에 시각을 확인하게 한다. 서버가 아직 안 떴거나 실패하면 다음 번에 다시 한다.
// 기록을 인터넷 서버로 옮긴 뒤에는 그쪽에서 보내므로, 같은 문자가 두 번 나가지 않게 여기서는 부르지 않는다.
let moved = null;
try { if (existsSync(".wrangler/online.json")) moved = JSON.parse(readFileSync(".wrangler/online.json", "utf8")); } catch { /* 깨진 파일은 없는 것으로 본다 */ }
if (moved?.moved) console.warn(`\n[주의] 기록을 인터넷 서버로 옮겼어요. 이제 ${moved.url} 에서 적어 주세요.\n여기에 적은 것은 인터넷 서버에 들어가지 않고, 자동 문자도 여기서는 나가지 않아요.\n`);
const tick = setInterval(() => { if (moved?.moved) return; fetch("http://127.0.0.1:8787/api/sms-tick", { method: "POST", signal: AbortSignal.timeout(50_000) }).catch(() => {}); }, 60_000);
const stop = () => { clearInterval(tick);  for (const p of procs) p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
