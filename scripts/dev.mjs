// 미리보기: 화면(vite, 5173)을 바로 띄우고, 로컬 D1 준비 → wrangler dev(8787, /api)는 그 뒤에 병렬로.
// dist 가 없으면 wrangler 가 assets.directory 오류로 죽으므로 먼저 만든다. 한쪽이 죽어도 다른 쪽은 유지한다.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { ensureInstalled } from "./install.mjs";

if (!ensureInstalled()) process.exit(1);

mkdirSync("dist", { recursive: true });
const procs = [];
const run = (cmd, args, stdin = "inherit") => { const p = spawn(cmd, args, { stdio: [stdin, "inherit", "inherit"] }); procs.push(p); return p; };
run(process.execPath, ["node_modules/vite/bin/vite.js", "--strictPort"]);
run(process.execPath, ["scripts/db-init.mjs"]).on("exit", code => {
  if (code) console.error(`db-init exited ${code}; starting the API anyway`);
  // wrangler 가 키보드를 잡으면 Ctrl+C 가 wrangler 만 끄고 나머지는 켜진 채 남으므로 키보드를 주지 않는다.
  run(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--ip", "0.0.0.0", "--port", "8787"], "ignore");
});
// 자동 문자: 켜져 있는 동안 1분마다 서버에 시각을 확인하게 한다. 서버가 아직 안 떴거나 실패하면 다음 번에 다시 한다.
const tick = setInterval(() => { fetch("http://127.0.0.1:8787/api/sms-tick", { method: "POST", signal: AbortSignal.timeout(50_000) }).catch(() => {}); }, 60_000);
const stop = () => { clearInterval(tick);  for (const p of procs) p.kill("SIGTERM"); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
